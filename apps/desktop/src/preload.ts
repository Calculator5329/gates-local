import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { BRIDGE_KEY, IPC, type BridgeState, type GatesLocalBridge, type RestartResult, type UpdateAndRestartResult } from "./bridge.ts";

const bridge: GatesLocalBridge = {
  updateApprovalVersion: 2,
  syncTitleBar: async (colors) => { await ipcRenderer.invoke(IPC.titleBar, colors); },
  getState: async () => (await ipcRenderer.invoke(IPC.getState)) as BridgeState,
  getServerUrl: async () => {
    const state = (await ipcRenderer.invoke(IPC.getState)) as BridgeState;
    return state.status === "ready" ? state.serverUrl : null;
  },
  onState: (listener) => {
    const handler = (_event: IpcRendererEvent, state: BridgeState) => listener(state);
    ipcRenderer.on(IPC.state, handler);
    return () => {
      ipcRenderer.removeListener(IPC.state, handler);
    };
  },
  restart: async () => (await ipcRenderer.invoke(IPC.restart)) as RestartResult,
  reloadClient: async () => {
    await ipcRenderer.invoke(IPC.reloadClient);
  },
  updateAndRestart: async (request) => (await ipcRenderer.invoke(IPC.updateAndRestart, request)) as UpdateAndRestartResult,
  dataFolder: async () => (await ipcRenderer.invoke(IPC.dataFolder)) as string,
  openDataFolder: async () => (await ipcRenderer.invoke(IPC.openDataFolder)) as string | null,
  modelsFolder: async () => (await ipcRenderer.invoke(IPC.modelsFolder)) as string | null,
  openModelsFolder: async () => (await ipcRenderer.invoke(IPC.openModelsFolder)) as string | null,
  pickFolder: async (start) => (await ipcRenderer.invoke(IPC.pickFolder, start)) as string | null,
  showUpdate: async (version) => (await ipcRenderer.invoke(IPC.showUpdate, version)) as string | null,
  saveFile: async (file) => (await ipcRenderer.invoke(IPC.saveFile, file)) === true,
  savePdf: async (page) => (await ipcRenderer.invoke(IPC.savePdf, page)) === true,
  openChatFile: async (file) => (await ipcRenderer.invoke(IPC.openChatFile, file)) === true,
};

contextBridge.exposeInMainWorld(BRIDGE_KEY, bridge);
