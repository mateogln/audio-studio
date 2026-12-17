from __future__ import annotations

import threading
import time
from pathlib import Path

from gi.repository import Gio, GLib

from backend.desktop_app import main as desktop_main
from backend.tray_sni import StatusNotifierTray


def test_desktop_app_module_imports_cleanly():
    assert callable(desktop_main)


def test_tray_sni_dbus_methods_and_variant_serialization(tmp_path: Path):
    events = {"toggle_win": 0, "toggle_bypass": 0, "presets": [], "restore_a2dp": 0, "quit": 0}
    loop = GLib.MainLoop()

    tray = StatusNotifierTray(
        icon_theme_dir=tmp_path,
        on_toggle_window=lambda: events.__setitem__("toggle_win", events["toggle_win"] + 1),
        on_toggle_bypass=lambda: events.__setitem__("toggle_bypass", events["toggle_bypass"] + 1),
        on_apply_preset=lambda pid: events["presets"].append(pid),
        on_restore_a2dp=lambda: events.__setitem__("restore_a2dp", events["restore_a2dp"] + 1),
        on_quit=lambda: events.__setitem__("quit", events["quit"] + 1),
        get_summary=lambda: {
            "output_label": "Built-in Audio (48 kHz)",
            "bypass_on": True,
            "preset_id": "cinema_precise",
            "hfp_warning": False,
            "window_visible": True,
        },
        register_watcher=False,
    )

    t = threading.Thread(target=loop.run, daemon=True)
    t.start()
    tray.start()

    try:
        # Wait briefly for bus name acquisition
        conn = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        deadline = time.monotonic() + 2.0
        while time.monotonic() < deadline and not tray.reg_ids:
            time.sleep(0.02)
        assert tray.reg_ids

        # Call GetAll on org.kde.StatusNotifierItem
        sni_props = conn.call_sync(
            tray.bus_name,
            "/StatusNotifierItem",
            "org.freedesktop.DBus.Properties",
            "GetAll",
            GLib.Variant("(s)", ("org.kde.StatusNotifierItem",)),
            GLib.VariantType("(a{sv})"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        ).unpack()[0]
        assert sni_props["Id"] == "xm2-spatial-studio"
        assert sni_props["WindowId"] == 0
        assert sni_props["IconPixmap"] == []

        # Call GetAll on com.canonical.dbusmenu
        menu_props = conn.call_sync(
            tray.bus_name,
            "/MenuBar",
            "org.freedesktop.DBus.Properties",
            "GetAll",
            GLib.Variant("(s)", ("com.canonical.dbusmenu",)),
            GLib.VariantType("(a{sv})"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        ).unpack()[0]
        assert menu_props["Version"] == 3
        assert menu_props["IconThemePath"] == [str(tmp_path)]

        # Call GetLayout(0, -1, []) and GetLayout(10, 0, [])
        rev, layout = conn.call_sync(
            tray.bus_name,
            "/MenuBar",
            "com.canonical.dbusmenu",
            "GetLayout",
            GLib.Variant("(iias)", (0, -1, [])),
            GLib.VariantType("(u(ia{sv}av))"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        ).unpack()
        assert rev >= 1
        assert layout[0] == 0
        assert layout[1]["children-display"] == "submenu"
        assert len(layout[2]) >= 8

        _, sub_layout = conn.call_sync(
            tray.bus_name,
            "/MenuBar",
            "com.canonical.dbusmenu",
            "GetLayout",
            GLib.Variant("(iias)", (10, 0, [])),
            GLib.VariantType("(u(ia{sv}av))"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        ).unpack()
        assert sub_layout[0] == 10
        assert "Musique BS2B" in sub_layout[1]["label"]

        # Call GetGroupProperties (this exact call triggered the TypeError before the fix)
        grp_all = conn.call_sync(
            tray.bus_name,
            "/MenuBar",
            "com.canonical.dbusmenu",
            "GetGroupProperties",
            GLib.Variant("(aias)", ([0, 1, 2, 3, 4, 10, 99], [])),
            GLib.VariantType("(a(ia{sv}))"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        ).unpack()[0]
        by_id = dict(grp_all)
        assert by_id[0]["children-display"] == "submenu"
        assert by_id[3]["toggle-type"] == "checkmark"
        assert by_id[3]["toggle-state"] == 1
        assert by_id[4]["type"] == "separator"
        assert by_id[99]["enabled"] is True

        grp_filtered = conn.call_sync(
            tray.bus_name,
            "/MenuBar",
            "com.canonical.dbusmenu",
            "GetGroupProperties",
            GLib.Variant("(aias)", ([], ["label", "enabled"])),
            GLib.VariantType("(a(ia{sv}))"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        ).unpack()[0]
        assert len(grp_filtered) >= 8

        # Call GetProperty
        prop_val = conn.call_sync(
            tray.bus_name,
            "/MenuBar",
            "com.canonical.dbusmenu",
            "GetProperty",
            GLib.Variant("(is)", (3, "toggle-state")),
            GLib.VariantType("(v)"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        ).unpack()[0]
        assert prop_val == 1

        root_prop = conn.call_sync(
            tray.bus_name,
            "/MenuBar",
            "com.canonical.dbusmenu",
            "GetProperty",
            GLib.Variant("(is)", (0, "children-display")),
            GLib.VariantType("(v)"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        ).unpack()[0]
        assert root_prop == "submenu"

        # Call AboutToShow & AboutToShowGroup
        need_update = conn.call_sync(
            tray.bus_name,
            "/MenuBar",
            "com.canonical.dbusmenu",
            "AboutToShow",
            GLib.Variant("(i)", (0,)),
            GLib.VariantType("(b)"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        ).unpack()[0]
        assert need_update is False

        updates, errs = conn.call_sync(
            tray.bus_name,
            "/MenuBar",
            "com.canonical.dbusmenu",
            "AboutToShowGroup",
            GLib.Variant("(ai)", ([0, 1, 2],)),
            GLib.VariantType("(aiai)"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        ).unpack()
        assert updates == [] and errs == []

        # Call Event & EventGroup
        conn.call_sync(
            tray.bus_name,
            "/MenuBar",
            "com.canonical.dbusmenu",
            "Event",
            GLib.Variant("(isvu)", (3, "clicked", GLib.Variant("i", 0), 0)),
            None,
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        )
        conn.call_sync(
            tray.bus_name,
            "/MenuBar",
            "com.canonical.dbusmenu",
            "EventGroup",
            GLib.Variant("(a(isvu))", ([(12, "clicked", GLib.Variant("i", 0), 0)],)),
            GLib.VariantType("(ai)"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        )
        time.sleep(0.1)
        assert events["toggle_bypass"] == 1
        assert events["presets"] == ["cinema_precise"]
    finally:
        tray.stop()
        loop.quit()
        t.join(timeout=2.0)


def test_tray_sni_truthy_callbacks_run_once_and_dynamic_features(tmp_path: Path):
    """Regression test: callbacks returning truthy dicts/tuples must NOT loop infinitely in GLib.idle_add."""
    counts = {"bypass": 0, "preset": [], "eco": 0, "restore": 0}
    state = {
        "output_label": "WH-1000XM2 (LDAC)",
        "bypass_on": False,
        "preset_id": "user_custom_1",
        "preset_name": "Mon Preset Soir",
        "custom_presets": [{"id": "user_custom_1", "name": "Mon Preset Soir"}],
        "eco_mode": False,
        "hfp_warning": True,
        "window_visible": False,
    }
    loop = GLib.MainLoop()

    def truthy_bypass():
        counts["bypass"] += 1
        return {"full_state": True}  # truthy dict (matches controller.toggle_bypass)

    def truthy_preset(pid: str):
        counts["preset"].append(pid)
        return ({"preset": pid}, True)  # truthy tuple

    def truthy_eco():
        counts["eco"] += 1
        state["eco_mode"] = not state["eco_mode"]
        return True

    def truthy_restore():
        counts["restore"] += 1
        return ("restored", True)

    tray = StatusNotifierTray(
        icon_theme_dir=tmp_path,
        on_toggle_window=lambda: True,
        on_toggle_bypass=truthy_bypass,
        on_apply_preset=truthy_preset,
        on_restore_a2dp=truthy_restore,
        on_toggle_eco=truthy_eco,
        on_quit=lambda: True,
        get_summary=lambda: state,
        register_watcher=False,
    )

    t = threading.Thread(target=loop.run, daemon=True)
    t.start()
    tray.start()

    try:
        conn = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        deadline = time.monotonic() + 2.0
        while time.monotonic() < deadline and not tray.reg_ids:
            time.sleep(0.02)

        # Verify HFP NeedsAttention status & rich ToolTip
        sni_props = conn.call_sync(
            tray.bus_name,
            "/StatusNotifierItem",
            "org.freedesktop.DBus.Properties",
            "GetAll",
            GLib.Variant("(s)", ("org.kde.StatusNotifierItem",)),
            GLib.VariantType("(a{sv})"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        ).unpack()[0]
        assert sni_props["Status"] == "NeedsAttention"
        assert "XM2 Spatial Studio" in sni_props["ToolTip"][2]
        assert "Mon Preset Soir" in sni_props["ToolTip"][3]

        # Fetch layout to verify custom preset (id 100) and Eco toggle (id 5)
        rev1, layout = conn.call_sync(
            tray.bus_name,
            "/MenuBar",
            "com.canonical.dbusmenu",
            "GetLayout",
            GLib.Variant("(iias)", (0, -1, [])),
            GLib.VariantType("(u(ia{sv}av))"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        ).unpack()
        child_by_id = {item[0]: item[1] for item in layout[2]}
        assert 5 in child_by_id
        assert "Éco" in child_by_id[5]["label"]
        assert 100 in child_by_id
        assert "Mon Preset Soir" in child_by_id[100]["label"]
        assert child_by_id[100]["toggle-state"] == 1

        # After refresh_menu(), AboutToShow(0) must signal needUpdate=True
        tray.refresh_menu()
        need_update = conn.call_sync(
            tray.bus_name,
            "/MenuBar",
            "com.canonical.dbusmenu",
            "AboutToShow",
            GLib.Variant("(i)", (0,)),
            GLib.VariantType("(b)"),
            Gio.DBusCallFlags.NONE,
            2000,
            None,
        ).unpack()[0]
        assert need_update is True
        assert tray.revision > rev1

        # Trigger clicks on Bypass (3), Eco (5), Custom Preset (100), Restore A2DP (20)
        for item_id in (3, 5, 100, 20):
            conn.call_sync(
                tray.bus_name,
                "/MenuBar",
                "com.canonical.dbusmenu",
                "Event",
                GLib.Variant("(isvu)", (item_id, "clicked", GLib.Variant("i", 0), 0)),
                None,
                Gio.DBusCallFlags.NONE,
                2000,
                None,
            )

        # Wait 250ms: if GLib.idle_add looped on truthy returns, counts would skyrocket to thousands
        time.sleep(0.25)
        assert counts["bypass"] == 1
        assert counts["eco"] == 1
        assert counts["preset"] == ["user_custom_1"]
        assert counts["restore"] == 1
    finally:
        tray.stop()
        loop.quit()
        t.join(timeout=2.0)
