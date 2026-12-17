from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from typing import Any, Callable, Dict, Optional, Set

from fastapi import FastAPI, File, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .autoeq import AutoEqLibrary
from .config import FRONTEND_DIST_DIR, WH1000XM2_MAC
from .hrir_loader import HrirLibrary
from .pipewire_manager import PipeWireManager
from .presets import PresetManager
from .shm_bridge import DspBridge


class StudioController:
    def __init__(
        self,
        bridge: DspBridge,
        pw: PipeWireManager,
        preset_mgr: PresetManager,
        on_window_show: Optional[Callable[[], None]] = None,
        on_window_hide: Optional[Callable[[], None]] = None,
        on_app_quit: Optional[Callable[[], None]] = None,
        on_tray_refresh: Optional[Callable[[], None]] = None,
    ) -> None:
        self.bridge = bridge
        self.pw = pw
        self.preset_mgr = preset_mgr
        self.on_window_show = on_window_show
        self.on_window_hide = on_window_hide
        self.on_app_quit = on_app_quit
        self.on_tray_refresh = on_tray_refresh
        self.ws_clients: Set[WebSocket] = set()
        self._loop: Optional[asyncio.AbstractEventLoop] = None

        self.pw._last_device_switch_cb = self._on_device_switched
        self.pw.on_state_change = self._schedule_state_broadcast

    def _on_device_switched(self, device_key: str, wired_anc_mode: str) -> None:
        """Auto-recall per-device profile or smart default AutoEq when hardware output changes."""
        mem = self.pw.device_memory.get(device_key)
        if mem:
            pid = mem.get("preset_id")
            aeq_id = mem.get("autoeq_profile_id")
            if pid and self.preset_mgr.get(pid):
                self.apply_preset(pid, remember=False)
            if aeq_id and aeq_id in self.bridge.autoeq_lib.profiles:
                self.bridge.update_state({"autoeq_profile_id": aeq_id})
        else:
            # Smart first-time defaults based on connection type
            snap = self.pw.get_hardware_snapshot()
            active = snap.get("active_sink")
            if active:
                if active["kind"] == "bluetooth":
                    if active.get("is_xm2"):
                        self.bridge.update_state({"autoeq_profile_id": "xm2_bt_harman", "autoeq_intensity_pct": 100.0})
                elif active["kind"] == "wired_analog":
                    if "headphones" in active.get("active_port", "").lower():
                        aeq = "xm2_wired_passive" if wired_anc_mode == "passive" else "xm2_wired_anc_on"
                        self.bridge.update_state({"autoeq_profile_id": aeq, "autoeq_intensity_pct": 100.0})
                    else:
                        # Laptop internal speakers -> flat reference
                        self.bridge.update_state({"autoeq_profile_id": "flat_reference"})
        self._schedule_state_broadcast()
        if self.on_tray_refresh:
            self.on_tray_refresh()

    def _schedule_state_broadcast(self) -> None:
        if self._loop and self._loop.is_running():
            self._loop.call_soon_threadsafe(lambda: asyncio.create_task(self.broadcast_state()))
        if self.on_tray_refresh:
            self.on_tray_refresh()

    def full_state(self) -> Dict[str, Any]:
        return {
            "dsp": self.bridge.get_public_state(),
            "hardware": self.pw.get_hardware_snapshot(),
            "autoeq_profiles": self.bridge.autoeq_lib.list_all(),
            "hrir_profiles": self.bridge.hrir_lib.list_all(),
            "presets": self.preset_mgr.list_all(),
        }

    def apply_preset(self, preset_id: str, remember: bool = True) -> Dict[str, Any]:
        preset = self.preset_mgr.get(preset_id)
        if not preset:
            raise KeyError(f"Preset introuvable: {preset_id}")
        patch = dict(preset["params"])
        patch["preset_id"] = preset["id"]
        self.bridge.update_state(patch)
        if remember:
            self.pw.remember_profile_for_current_device(
                self.bridge.state["preset_id"],
                self.bridge.state["autoeq_profile_id"],
            )
        if self.on_tray_refresh:
            self.on_tray_refresh()
        return self.full_state()

    def toggle_bypass(self) -> Dict[str, Any]:
        cur = self.bridge.state.get("bypass_mode", "off")
        nxt = "loudness_match" if cur == "off" else "off"
        self.bridge.update_state({"bypass_mode": nxt})
        if self.on_tray_refresh:
            self.on_tray_refresh()
        self._schedule_state_broadcast()
        return self.full_state()

    async def broadcast_state(self) -> None:
        if not self.ws_clients:
            return
        payload = {"type": "state", "data": self.full_state()}
        dead = []
        for ws in list(self.ws_clients):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.ws_clients.discard(ws)


class ParamsPatch(BaseModel):
    patch: Dict[str, Any]


class PresetApplyBody(BaseModel):
    preset_id: str


class PresetSaveBody(BaseModel):
    name: str
    description: str = ""


class PresetImportBody(BaseModel):
    raw_json: str


class AutoEqImportBody(BaseModel):
    name: str
    raw_text: str


class DeviceSelectBody(BaseModel):
    sink_name: str


class DeviceVolumeBody(BaseModel):
    sink_name: str
    volume_pct: int


class WiredModeBody(BaseModel):
    mode: str


class SampleRateBody(BaseModel):
    mode: str


class QuantumBody(BaseModel):
    quantum: int


class BtProfileBody(BaseModel):
    card_name: str
    profile_name: str


class BtRestoreBody(BaseModel):
    card_name: Optional[str] = None


class BtAutoLockBody(BaseModel):
    enabled: bool


class BtConnectBody(BaseModel):
    mac: str = WH1000XM2_MAC


class StreamRouteBody(BaseModel):
    stream_index: int
    target: str


class TelemetryToggleBody(BaseModel):
    enabled: bool


def create_app(controller: StudioController) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        loop = asyncio.get_running_loop()
        controller._loop = loop
        await controller.pw.start_event_monitor(loop)
        tel_task = asyncio.create_task(_telemetry_loop(controller))
        try:
            yield
        finally:
            tel_task.cancel()
            try:
                await tel_task
            except asyncio.CancelledError:
                pass

    app = FastAPI(title="XM2 Spatial Studio", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/state")
    def get_state() -> Dict[str, Any]:
        return controller.full_state()

    @app.post("/api/params")
    async def update_params(body: ParamsPatch) -> Dict[str, Any]:
        dsp = controller.bridge.update_state(body.patch)
        if any(k in body.patch for k in ("autoeq_profile_id", "preset_id")):
            controller.pw.remember_profile_for_current_device(
                controller.bridge.state["preset_id"],
                controller.bridge.state["autoeq_profile_id"],
            )
        if controller.on_tray_refresh:
            controller.on_tray_refresh()
        return {"dsp": dsp}

    @app.post("/api/preset/apply")
    async def apply_preset(body: PresetApplyBody) -> Dict[str, Any]:
        try:
            st = controller.apply_preset(body.preset_id)
            await controller.broadcast_state()
            return st
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/preset/save")
    async def save_preset(body: PresetSaveBody) -> Dict[str, Any]:
        saved = controller.preset_mgr.save_user_preset(
            name=body.name,
            params=dict(controller.bridge.state),
            description=body.description,
        )
        controller.bridge.update_state({"preset_id": saved["id"]})
        await controller.broadcast_state()
        return {"preset": saved, "state": controller.full_state()}

    @app.delete("/api/preset/{preset_id}")
    async def delete_preset(preset_id: str) -> Dict[str, Any]:
        ok = controller.preset_mgr.delete_user_preset(preset_id)
        if not ok:
            raise HTTPException(status_code=400, detail="Impossible de supprimer ce preset.")
        await controller.broadcast_state()
        return controller.full_state()

    @app.get("/api/preset/{preset_id}/export")
    def export_preset(preset_id: str) -> PlainTextResponse:
        try:
            txt = controller.preset_mgr.export_json(preset_id)
            return PlainTextResponse(txt, media_type="application/json")
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/preset/import")
    async def import_preset(body: PresetImportBody) -> Dict[str, Any]:
        try:
            preset = controller.preset_mgr.import_json(body.raw_json)
            st = controller.apply_preset(preset["id"])
            await controller.broadcast_state()
            return st
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/autoeq/import")
    async def import_autoeq(body: AutoEqImportBody) -> Dict[str, Any]:
        try:
            prof = controller.bridge.autoeq_lib.import_custom(body.name, body.raw_text)
            controller.bridge.update_state({"autoeq_profile_id": prof.id, "autoeq_intensity_pct": 100.0})
            controller.pw.remember_profile_for_current_device(
                controller.bridge.state["preset_id"],
                prof.id,
            )
            await controller.broadcast_state()
            return controller.full_state()
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/autoeq/refresh")
    async def refresh_autoeq() -> Dict[str, Any]:
        prof = await asyncio.to_thread(controller.bridge.autoeq_lib.refresh_xm2_from_autoeq)
        await controller.broadcast_state()
        return {"refreshed": prof is not None, "state": controller.full_state()}

    @app.delete("/api/autoeq/{profile_id}")
    async def delete_autoeq(profile_id: str) -> Dict[str, Any]:
        if not controller.bridge.autoeq_lib.delete_custom(profile_id):
            raise HTTPException(status_code=400, detail="Profil intégré non supprimable.")
        if controller.bridge.state["autoeq_profile_id"] == profile_id:
            controller.bridge.update_state({"autoeq_profile_id": "xm2_bt_harman"})
        await controller.broadcast_state()
        return controller.full_state()

    @app.post("/api/hrir/upload")
    async def upload_hrir(file: UploadFile = File(...)) -> Dict[str, Any]:
        data = await file.read()
        if len(data) > 25 * 1024 * 1024:
            raise HTTPException(status_code=400, detail="Fichier trop volumineux (>25 Mo).")
        try:
            meta = controller.bridge.hrir_lib.import_file(file.filename or "custom.wav", data)
            controller.bridge.update_state({"spatial_engine": "hrir", "hrir_profile_id": meta.id})
            await controller.broadcast_state()
            return {"imported": meta.to_dict(), "state": controller.full_state()}
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/device/select")
    async def select_device(body: DeviceSelectBody) -> Dict[str, Any]:
        ok = await asyncio.to_thread(controller.pw.select_output_sink, body.sink_name)
        if not ok:
            raise HTTPException(status_code=404, detail="Sortie matérielle introuvable.")
        await controller.broadcast_state()
        return controller.full_state()

    @app.post("/api/device/volume")
    async def set_device_volume(body: DeviceVolumeBody) -> Dict[str, Any]:
        ok = await asyncio.to_thread(controller.pw.set_hardware_volume, body.sink_name, body.volume_pct)
        if not ok:
            raise HTTPException(status_code=400, detail="Impossible de régler le volume matériel.")
        await controller.broadcast_state()
        return controller.full_state()

    @app.post("/api/device/wired-mode")
    async def set_wired_mode(body: WiredModeBody) -> Dict[str, Any]:
        controller.pw.set_wired_anc_mode(body.mode)
        aeq_id = "xm2_wired_passive" if body.mode == "passive" else "xm2_wired_anc_on"
        controller.bridge.update_state({"autoeq_profile_id": aeq_id, "autoeq_intensity_pct": 100.0})
        controller.pw.remember_profile_for_current_device(
            controller.bridge.state["preset_id"],
            aeq_id,
        )
        await controller.broadcast_state()
        return controller.full_state()

    @app.post("/api/device/sample-rate")
    async def set_sample_rate(body: SampleRateBody) -> Dict[str, Any]:
        await asyncio.to_thread(controller.pw.set_sample_rate_mode, body.mode)
        await asyncio.sleep(0.15)
        controller.bridge.sync_sample_rate_if_changed()
        await controller.broadcast_state()
        return controller.full_state()

    @app.post("/api/device/quantum")
    async def set_quantum(body: QuantumBody) -> Dict[str, Any]:
        await asyncio.to_thread(controller.pw.set_quantum, body.quantum)
        await controller.broadcast_state()
        return controller.full_state()

    @app.post("/api/bluetooth/profile")
    async def set_bt_profile(body: BtProfileBody) -> Dict[str, Any]:
        ok = await asyncio.to_thread(controller.pw.set_bluetooth_profile, body.card_name, body.profile_name)
        if not ok:
            raise HTTPException(status_code=400, detail="Échec de bascule du codec Bluetooth.")
        await controller.broadcast_state()
        return controller.full_state()

    @app.post("/api/bluetooth/restore-a2dp")
    async def restore_bt_a2dp(body: BtRestoreBody) -> Dict[str, Any]:
        ok = await asyncio.to_thread(controller.pw.restore_a2dp, body.card_name)
        await controller.broadcast_state()
        return {"restored": ok, "state": controller.full_state()}

    @app.post("/api/bluetooth/auto-lock")
    async def set_bt_auto_lock(body: BtAutoLockBody) -> Dict[str, Any]:
        controller.pw.auto_lock_a2dp = bool(body.enabled)
        if body.enabled:
            await asyncio.to_thread(controller.pw.restore_a2dp, None)
        await controller.broadcast_state()
        return controller.full_state()

    @app.post("/api/bluetooth/connect")
    async def connect_bt(body: BtConnectBody) -> Dict[str, Any]:
        ok, msg = await controller.pw.connect_bluetooth_device(body.mac)
        await asyncio.sleep(0.6)
        await asyncio.to_thread(controller.pw._handle_graph_event)
        await controller.broadcast_state()
        return {"connected": ok, "message": msg, "state": controller.full_state()}

    @app.post("/api/streams/route")
    async def route_stream(body: StreamRouteBody) -> Dict[str, Any]:
        await asyncio.to_thread(controller.pw.set_stream_route_override, body.stream_index, body.target)
        await controller.broadcast_state()
        return controller.full_state()

    @app.post("/api/telemetry")
    async def toggle_telemetry(body: TelemetryToggleBody) -> Dict[str, Any]:
        controller.bridge.set_telemetry_enabled(body.enabled)
        if controller.on_tray_refresh:
            controller.on_tray_refresh()
        return {"telemetry_enabled": body.enabled}

    @app.post("/api/window/minimize")
    def minimize_window() -> Dict[str, bool]:
        if controller.on_window_hide:
            controller.on_window_hide()
        return {"ok": True}

    @app.post("/api/window/show")
    def show_window() -> Dict[str, bool]:
        if controller.on_window_show:
            controller.on_window_show()
        return {"ok": True}

    @app.post("/api/app/quit")
    def quit_app() -> Dict[str, bool]:
        if controller.on_app_quit:
            controller.on_app_quit()
        return {"ok": True}

    @app.websocket("/ws")
    async def websocket_endpoint(ws: WebSocket) -> None:
        await ws.accept()
        controller.ws_clients.add(ws)
        try:
            await ws.send_json({"type": "state", "data": controller.full_state()})
            while True:
                msg = await ws.receive_json()
                mtype = msg.get("type")
                if mtype == "patch" and isinstance(msg.get("data"), dict):
                    patch_data = msg["data"]
                    dsp = controller.bridge.update_state(patch_data)
                    await ws.send_json({"type": "dsp_ack", "data": dsp})
                    if controller.on_tray_refresh and any(
                        k in patch_data for k in ("bypass_mode", "preset_id", "telemetry_enabled")
                    ):
                        controller.on_tray_refresh()
                elif mtype == "ping":
                    await ws.send_json({"type": "pong"})
        except WebSocketDisconnect:
            pass
        except Exception:
            pass
        finally:
            controller.ws_clients.discard(ws)

    if FRONTEND_DIST_DIR.is_dir():
        app.mount("/", StaticFiles(directory=str(FRONTEND_DIST_DIR), html=True), name="frontend")

    return app


async def _telemetry_loop(controller: StudioController) -> None:
    tick = 0
    while True:
        try:
            controller.bridge.sync_sample_rate_if_changed()
            if controller.ws_clients:
                tel_on = bool(controller.bridge.shm.telemetry_enabled)
                if tel_on or (tick % 20 == 0):
                    tel = controller.bridge.read_telemetry()
                    payload = {"type": "telemetry", "data": tel}
                    dead = []
                    for ws in list(controller.ws_clients):
                        try:
                            await ws.send_json(payload)
                        except Exception:
                            dead.append(ws)
                    for ws in dead:
                        controller.ws_clients.discard(ws)
            tick += 1
            await asyncio.sleep(0.024 if controller.bridge.shm.telemetry_enabled else 0.12)
        except asyncio.CancelledError:
            break
        except Exception:
            await asyncio.sleep(0.1)
