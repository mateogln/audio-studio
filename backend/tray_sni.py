from __future__ import annotations

import os
from pathlib import Path
from typing import Callable, Optional

from gi.repository import Gio, GLib


SNI_XML = """
<node>
  <interface name="org.kde.StatusNotifierItem">
    <method name="ContextMenu">
      <arg type="i" name="x" direction="in"/>
      <arg type="i" name="y" direction="in"/>
    </method>
    <method name="Activate">
      <arg type="i" name="x" direction="in"/>
      <arg type="i" name="y" direction="in"/>
    </method>
    <method name="ProvideXdgActivationToken">
      <arg type="s" name="token" direction="in"/>
    </method>
    <method name="SecondaryActivate">
      <arg type="i" name="x" direction="in"/>
      <arg type="i" name="y" direction="in"/>
    </method>
    <method name="XAyatanaSecondaryActivate">
      <arg type="u" name="timestamp" direction="in"/>
    </method>
    <method name="Scroll">
      <arg type="i" name="delta" direction="in"/>
      <arg type="s" name="orientation" direction="in"/>
    </method>
    <signal name="NewTitle"/>
    <signal name="NewIcon"/>
    <signal name="NewAttentionIcon"/>
    <signal name="NewOverlayIcon"/>
    <signal name="NewToolTip"/>
    <signal name="NewStatus">
      <arg type="s" name="status"/>
    </signal>
    <signal name="NewIconThemePath">
      <arg type="s" name="icon_theme_path"/>
    </signal>
    <signal name="NewMenu"/>
    <property name="Category" type="s" access="read"/>
    <property name="Id" type="s" access="read"/>
    <property name="Title" type="s" access="read"/>
    <property name="Status" type="s" access="read"/>
    <property name="WindowId" type="i" access="read"/>
    <property name="IconThemePath" type="s" access="read"/>
    <property name="Menu" type="o" access="read"/>
    <property name="ItemIsMenu" type="b" access="read"/>
    <property name="IconName" type="s" access="read"/>
    <property name="IconPixmap" type="a(iiay)" access="read"/>
    <property name="OverlayIconName" type="s" access="read"/>
    <property name="OverlayIconPixmap" type="a(iiay)" access="read"/>
    <property name="AttentionIconName" type="s" access="read"/>
    <property name="AttentionIconPixmap" type="a(iiay)" access="read"/>
    <property name="AttentionMovieName" type="s" access="read"/>
    <property name="ToolTip" type="(sa(iiay)ss)" access="read"/>
  </interface>
</node>
"""

DBUSMENU_XML = """
<node>
  <interface name="com.canonical.dbusmenu">
    <property name="Version" type="u" access="read"/>
    <property name="TextDirection" type="s" access="read"/>
    <property name="Status" type="s" access="read"/>
    <property name="IconThemePath" type="as" access="read"/>
    <method name="GetLayout">
      <arg type="i" name="parentId" direction="in"/>
      <arg type="i" name="recursionDepth" direction="in"/>
      <arg type="as" name="propertyNames" direction="in"/>
      <arg type="u" name="revision" direction="out"/>
      <arg type="(ia{sv}av)" name="layout" direction="out"/>
    </method>
    <method name="GetGroupProperties">
      <arg type="ai" name="ids" direction="in"/>
      <arg type="as" name="propertyNames" direction="in"/>
      <arg type="a(ia{sv})" name="properties" direction="out"/>
    </method>
    <method name="GetProperty">
      <arg type="i" name="id" direction="in"/>
      <arg type="s" name="name" direction="in"/>
      <arg type="v" name="value" direction="out"/>
    </method>
    <method name="Event">
      <arg type="i" name="id" direction="in"/>
      <arg type="s" name="eventId" direction="in"/>
      <arg type="v" name="data" direction="in"/>
      <arg type="u" name="timestamp" direction="in"/>
    </method>
    <method name="EventGroup">
      <arg type="a(isvu)" name="events" direction="in"/>
      <arg type="ai" name="idErrors" direction="out"/>
    </method>
    <method name="AboutToShow">
      <arg type="i" name="id" direction="in"/>
      <arg type="b" name="needUpdate" direction="out"/>
    </method>
    <method name="AboutToShowGroup">
      <arg type="ai" name="ids" direction="in"/>
      <arg type="ai" name="updatesNeeded" direction="out"/>
      <arg type="ai" name="idErrors" direction="out"/>
    </method>
    <signal name="ItemsPropertiesUpdated">
      <arg type="a(ia{sv})" name="updatedProps"/>
      <arg type="a(ias)" name="removedProps"/>
    </signal>
    <signal name="LayoutUpdated">
      <arg type="u" name="revision"/>
      <arg type="i" name="parent"/>
    </signal>
    <signal name="ItemActivationRequested">
      <arg type="i" name="id"/>
      <arg type="u" name="timestamp"/>
    </signal>
  </interface>
</node>
"""

BUILTIN_TRAY_PRESETS: list[tuple[int, str, str]] = [
    (10, "music_bs2b", "Musique BS2B"),
    (11, "pure_direct", "Pure Direct"),
    (12, "cinema_precise", "Cinéma Précis"),
    (13, "cinema_wide", "Cinéma Large"),
    (14, "gaming_competitive", "Gaming"),
    (15, "night_dialogue", "Nuit / Dialogues"),
]


def _run_once(fn: Callable[[], object]) -> bool:
    """Execute a callback once on the GLib main loop and ALWAYS return GLib.SOURCE_REMOVE.

    Prevents infinite 100%-CPU loops when callbacks return truthy values (e.g. dicts/tuples).
    """
    try:
        fn()
    except Exception:
        pass
    return GLib.SOURCE_REMOVE


class StatusNotifierTray:
    """Native GNOME/KDE StatusNotifierItem + D-BusMenu tray controller using Gio.DBusConnection."""

    def __init__(
        self,
        icon_theme_dir: Path,
        on_toggle_window: Callable[[], object],
        on_toggle_bypass: Callable[[], object],
        on_apply_preset: Callable[[str], object],
        on_restore_a2dp: Callable[[], object],
        on_quit: Callable[[], object],
        get_summary: Callable[[], dict],
        on_toggle_eco: Optional[Callable[[], object]] = None,
        register_watcher: bool = True,
    ) -> None:
        self.icon_theme_dir = icon_theme_dir
        self.on_toggle_window = on_toggle_window
        self.on_toggle_bypass = on_toggle_bypass
        self.on_apply_preset = on_apply_preset
        self.on_restore_a2dp = on_restore_a2dp
        self.on_quit = on_quit
        self.on_toggle_eco = on_toggle_eco
        self.get_summary = get_summary
        self.register_watcher = register_watcher

        self.bus_name = f"org.freedesktop.StatusNotifierItem-{os.getpid()}-1"
        self.conn: Optional[Gio.DBusConnection] = None
        self.owner_id: int = 0
        self.watcher_id: int = 0
        self.reg_ids: list[int] = []
        self.revision = 1
        self._last_sent_revision = 1
        self._dynamic_preset_ids: dict[int, str] = {}

    def start(self) -> None:
        try:
            self.conn = Gio.bus_get_sync(Gio.BusType.SESSION, None)
            sni_info = Gio.DBusNodeInfo.new_for_xml(SNI_XML)
            menu_info = Gio.DBusNodeInfo.new_for_xml(DBUSMENU_XML)

            r1 = self.conn.register_object(
                "/StatusNotifierItem",
                sni_info.interfaces[0],
                self._on_sni_call,
                self._on_sni_get_prop,
                None,
            )
            r2 = self.conn.register_object(
                "/MenuBar",
                menu_info.interfaces[0],
                self._on_menu_call,
                self._on_menu_get_prop,
                None,
            )
            self.reg_ids.extend([r1, r2])

            self.owner_id = Gio.bus_own_name_on_connection(
                self.conn,
                self.bus_name,
                Gio.BusNameOwnerFlags.NONE,
                self._on_name_acquired,
                None,
            )

            # Auto re-register if GNOME Shell / StatusNotifierWatcher restarts or unlocks
            if self.register_watcher:
                self.watcher_id = Gio.bus_watch_name_on_connection(
                    self.conn,
                    "org.kde.StatusNotifierWatcher",
                    Gio.BusNameWatcherFlags.NONE,
                    self._on_watcher_appeared,
                    None,
                )
        except Exception:
            pass

    def _register_with_watcher(self) -> None:
        if not self.register_watcher or not self.conn:
            return
        try:
            self.conn.call(
                "org.kde.StatusNotifierWatcher",
                "/StatusNotifierWatcher",
                "org.kde.StatusNotifierWatcher",
                "RegisterStatusNotifierItem",
                GLib.Variant("(s)", (self.bus_name,)),
                None,
                Gio.DBusCallFlags.NONE,
                -1,
                None,
                None,
            )
        except Exception:
            pass

    def _on_name_acquired(self, conn: Gio.DBusConnection, name: str) -> None:
        self._register_with_watcher()

    def _on_watcher_appeared(self, conn: Gio.DBusConnection, name: str, owner: str) -> None:
        self._register_with_watcher()

    def refresh_menu(self) -> None:
        if not self.conn:
            return
        self.revision += 1
        try:
            summary = self.get_summary()
            status = "NeedsAttention" if summary.get("hfp_warning") else "Active"
            self.conn.emit_signal(
                None,
                "/MenuBar",
                "com.canonical.dbusmenu",
                "LayoutUpdated",
                GLib.Variant("(ui)", (self.revision, 0)),
            )
            self.conn.emit_signal(
                None,
                "/StatusNotifierItem",
                "org.kde.StatusNotifierItem",
                "NewStatus",
                GLib.Variant("(s)", (status,)),
            )
            self.conn.emit_signal(
                None,
                "/StatusNotifierItem",
                "org.kde.StatusNotifierItem",
                "NewToolTip",
                None,
            )
            self.conn.emit_signal(
                None,
                "/StatusNotifierItem",
                "org.kde.StatusNotifierItem",
                "NewTitle",
                None,
            )
        except Exception:
            pass

    def stop(self) -> None:
        if self.watcher_id:
            try:
                Gio.bus_unwatch_name(self.watcher_id)
            except Exception:
                pass
            self.watcher_id = 0
        if self.conn:
            for rid in self.reg_ids:
                try:
                    self.conn.unregister_object(rid)
                except Exception:
                    pass
            self.reg_ids.clear()
        if self.owner_id:
            try:
                Gio.bus_unown_name(self.owner_id)
            except Exception:
                pass
            self.owner_id = 0

    def _on_sni_call(self, conn, sender, obj_path, iface, method, params, invocation) -> None:
        if method in ("Activate", "SecondaryActivate"):
            GLib.idle_add(_run_once, self.on_toggle_window)
        invocation.return_value(None)

    def _build_tooltip(self) -> tuple[str, list, str, str]:
        summary = self.get_summary()
        out_label = str(summary.get("output_label", "Audio actif"))
        bypass_on = bool(summary.get("bypass_on", False))
        hfp_warn = bool(summary.get("hfp_warning", False))
        preset_name = str(summary.get("preset_name") or summary.get("preset_id") or "")
        eco_on = bool(summary.get("eco_mode", False))

        if hfp_warn:
            state_txt = "Alerte Bluetooth HFP (qualité réduite)"
        elif bypass_on:
            state_txt = "Bypass A/B actif"
        else:
            state_txt = "DSP actif" + (" (Éco)" if eco_on else "")

        subtitle_parts = [state_txt, out_label]
        if preset_name:
            subtitle_parts.append(f"Profil : {preset_name}")
        return ("xm2-spatial-studio", [], "XM2 Spatial Studio", " · ".join(subtitle_parts))

    def _on_sni_get_prop(self, conn, sender, obj_path, iface, prop_name):
        if prop_name == "Category":
            return GLib.Variant("s", "ApplicationStatus")
        if prop_name == "Id":
            return GLib.Variant("s", "xm2-spatial-studio")
        if prop_name == "Title":
            return GLib.Variant("s", "XM2 Spatial Studio")
        if prop_name == "Status":
            summary = self.get_summary()
            return GLib.Variant("s", "NeedsAttention" if summary.get("hfp_warning") else "Active")
        if prop_name == "WindowId":
            return GLib.Variant("i", 0)
        if prop_name == "IconName":
            return GLib.Variant("s", "xm2-spatial-studio")
        if prop_name == "IconThemePath":
            return GLib.Variant("s", str(self.icon_theme_dir))
        if prop_name == "ItemIsMenu":
            return GLib.Variant("b", False)
        if prop_name == "Menu":
            return GLib.Variant("o", "/MenuBar")
        if prop_name in ("IconPixmap", "OverlayIconPixmap", "AttentionIconPixmap"):
            return GLib.Variant("a(iiay)", [])
        if prop_name in ("OverlayIconName", "AttentionIconName", "AttentionMovieName"):
            return GLib.Variant("s", "")
        if prop_name == "ToolTip":
            return GLib.Variant("(sa(iiay)ss)", self._build_tooltip())
        return None

    def _menu_items(self) -> list[dict]:
        summary = self.get_summary()
        out_label = summary.get("output_label", "Audio actif")
        bypass_on = bool(summary.get("bypass_on", False))
        active_preset = str(summary.get("preset_id", ""))
        hfp_warn = bool(summary.get("hfp_warning", False))
        win_visible = bool(summary.get("window_visible", True))
        eco_mode = bool(summary.get("eco_mode", False))

        status_badge = "Bypass" if bypass_on else "DSP actif"
        items: list[dict] = [
            {"id": 1, "label": f"{status_badge} · {out_label}", "enabled": False},
            {
                "id": 2,
                "label": "Masquer la fenêtre" if win_visible else "Ouvrir XM2 Spatial Studio",
                "enabled": True,
            },
            {
                "id": 3,
                "label": "Bypass A/B (Égalisé)",
                "enabled": True,
                "toggle-type": "checkmark",
                "toggle-state": 1 if bypass_on else 0,
            },
        ]

        if self.on_toggle_eco is not None:
            items.append(
                {
                    "id": 5,
                    "label": "Mode Éco (pause FFT/VU)",
                    "enabled": True,
                    "toggle-type": "checkmark",
                    "toggle-state": 1 if eco_mode else 0,
                }
            )

        items.append({"id": 4, "type": "separator"})

        # Built-in presets retain stable IDs 10..15; custom user presets get dynamic IDs 100+
        self._dynamic_preset_ids.clear()
        builtin_ids = {pid for _, pid, _ in BUILTIN_TRAY_PRESETS}
        for item_id, pid, lbl in BUILTIN_TRAY_PRESETS:
            self._dynamic_preset_ids[item_id] = pid
            items.append(
                {
                    "id": item_id,
                    "label": f"Preset : {lbl}",
                    "enabled": True,
                    "toggle-type": "radio",
                    "toggle-state": 1 if active_preset == pid else 0,
                }
            )

        extra_presets = summary.get("custom_presets") or []
        for idx, cp in enumerate(extra_presets[:12]):
            pid = str(cp.get("id", ""))
            name = str(cp.get("name", pid))
            if not pid or pid in builtin_ids:
                continue
            cid = 100 + idx
            self._dynamic_preset_ids[cid] = pid
            items.append(
                {
                    "id": cid,
                    "label": f"★ {name}",
                    "enabled": True,
                    "toggle-type": "radio",
                    "toggle-state": 1 if active_preset == pid else 0,
                }
            )

        if hfp_warn:
            items.append({"id": 19, "type": "separator"})
            items.append({"id": 20, "label": "⚠ Restaurer Bluetooth A2DP Hi-Res", "enabled": True})

        items.append({"id": 90, "type": "separator"})
        items.append({"id": 99, "label": "Quitter & Restaurer l'Audio", "enabled": True})
        return items

    @staticmethod
    def _item_props_dict(item: dict) -> dict[str, GLib.Variant]:
        props: dict[str, GLib.Variant] = {
            "visible": GLib.Variant("b", True),
        }
        if item.get("type") == "separator":
            props["type"] = GLib.Variant("s", "separator")
        else:
            props["label"] = GLib.Variant("s", str(item.get("label", "")))
            props["enabled"] = GLib.Variant("b", bool(item.get("enabled", True)))
            if "toggle-type" in item:
                props["toggle-type"] = GLib.Variant("s", str(item["toggle-type"]))
                props["toggle-state"] = GLib.Variant("i", int(item.get("toggle-state", 0)))
        return props

    @classmethod
    def _encode_item(cls, item: dict) -> GLib.Variant:
        return GLib.Variant("(ia{sv}av)", (int(item["id"]), cls._item_props_dict(item), []))

    def _on_menu_call(self, conn, sender, obj_path, iface, method, params, invocation) -> None:
        if method == "GetLayout":
            parent_id, recursion_depth, _prop_names = params.unpack()
            items = self._menu_items()
            if int(parent_id) == 0:
                children = [] if int(recursion_depth) == 0 else [self._encode_item(it) for it in items]
                root_props = {"children-display": GLib.Variant("s", "submenu")}
                layout = (0, root_props, children)
                self._last_sent_revision = self.revision
            else:
                found = next((it for it in items if int(it["id"]) == int(parent_id)), None)
                item_props = self._item_props_dict(found) if found else {}
                layout = (int(parent_id), item_props, [])
            invocation.return_value(GLib.Variant("(u(ia{sv}av))", (self.revision, layout)))
            return

        if method == "GetGroupProperties":
            raw_ids, prop_names = params.unpack()
            ids = set(int(x) for x in raw_ids)
            prop_filter = set(str(p) for p in prop_names)
            res = []
            if not raw_ids or 0 in ids:
                root_dict = {"children-display": GLib.Variant("s", "submenu")}
                if prop_filter:
                    root_dict = {k: v for k, v in root_dict.items() if k in prop_filter}
                res.append((0, root_dict))
            for it in self._menu_items():
                item_id = int(it["id"])
                if not raw_ids or item_id in ids:
                    pdict = self._item_props_dict(it)
                    if prop_filter:
                        pdict = {k: v for k, v in pdict.items() if k in prop_filter}
                    res.append((item_id, pdict))
            invocation.return_value(GLib.Variant("(a(ia{sv}))", (res,)))
            return

        if method == "GetProperty":
            item_id, prop_name = params.unpack()
            if int(item_id) == 0 and prop_name == "children-display":
                invocation.return_value(GLib.Variant("(v)", (GLib.Variant("s", "submenu"),)))
                return
            for it in self._menu_items():
                if int(it["id"]) == int(item_id):
                    val = self._item_props_dict(it).get(prop_name)
                    if val is None:
                        val = GLib.Variant("s", "")
                    invocation.return_value(GLib.Variant("(v)", (val,)))
                    return
            invocation.return_value(GLib.Variant("(v)", (GLib.Variant("s", ""),)))
            return

        if method == "AboutToShow":
            parent_id = int(params.unpack()[0])
            need_update = parent_id == 0 and self.revision != self._last_sent_revision
            invocation.return_value(GLib.Variant("(b)", (need_update,)))
            return

        if method == "AboutToShowGroup":
            ids = [int(x) for x in params.unpack()[0]]
            updates = [0] if (0 in ids and self.revision != self._last_sent_revision) else []
            invocation.return_value(GLib.Variant("(aiai)", (updates, [])))
            return

        if method == "Event":
            item_id, event_id, _, _ = params.unpack()
            if event_id == "clicked":
                self._dispatch_menu_click(int(item_id))
            invocation.return_value(None)
            return

        if method == "EventGroup":
            events = params.unpack()[0]
            for item_id, event_id, _, _ in events:
                if event_id == "clicked":
                    self._dispatch_menu_click(int(item_id))
            invocation.return_value(GLib.Variant("(ai)", ([],)))
            return

        invocation.return_value(None)

    def _dispatch_menu_click(self, item_id: int) -> None:
        if not self._dynamic_preset_ids:
            self._menu_items()

        if item_id == 2:
            GLib.idle_add(_run_once, self.on_toggle_window)
        elif item_id == 3:
            GLib.idle_add(_run_once, self.on_toggle_bypass)
        elif item_id == 5 and self.on_toggle_eco is not None:
            GLib.idle_add(_run_once, self.on_toggle_eco)
        elif item_id in self._dynamic_preset_ids:
            pid = self._dynamic_preset_ids[item_id]
            GLib.idle_add(_run_once, lambda p=pid: self.on_apply_preset(p))
        elif item_id == 20:
            GLib.idle_add(_run_once, self.on_restore_a2dp)
        elif item_id == 99:
            GLib.idle_add(_run_once, self.on_quit)

    def _on_menu_get_prop(self, conn, sender, obj_path, iface, prop_name):
        if prop_name == "Version":
            return GLib.Variant("u", 3)
        if prop_name == "TextDirection":
            return GLib.Variant("s", "ltr")
        if prop_name == "Status":
            return GLib.Variant("s", "normal")
        if prop_name == "IconThemePath":
            return GLib.Variant("as", [str(self.icon_theme_dir)])
        return None
