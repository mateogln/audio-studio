from __future__ import annotations

import threading
import time
from pathlib import Path

from gi.repository import Gio, GLib

from backend.tray_sni import StatusNotifierTray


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
