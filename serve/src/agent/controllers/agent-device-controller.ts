import type { RunnerRequest } from '../lib/request.ts';
import {
  AgentDeviceService,
  type AgentDeviceOperations,
} from '../services/agent-device-service.ts';

export class AgentDeviceController {
  private readonly service: AgentDeviceOperations;

  constructor(service: AgentDeviceOperations = new AgentDeviceService()) {
    this.service = service;
  }

  async handle(request: RunnerRequest): Promise<unknown> {
    const command = request.command;
    switch (command) {
      case 'devices.list':
        return await this.service.listDevices(request.platform);
      case 'configure':
        return await this.service.configure(request);
      case 'apps.list':
        return await this.service.listApps();
      case 'apps.install':
        return await this.service.installApp(request.appPath);
      case 'apps.open':
        return await this.service.openApp(request.timeoutMs);
      case 'apps.openUrl':
        return await this.service.openUrl(request.url, request.timeoutMs);
      case 'capture.snapshot':
        return await this.service.snapshot(request.forceFull);
      case 'capture.screenshot':
        return await this.service.screenshot(request.path);
      case 'interactions.click':
        return await this.service.click(request);
      case 'interactions.fill':
        return await this.service.fill(request);
      case 'interactions.press':
        return await this.service.press(request);
      case 'scroll':
        return await this.service.scroll(request);
      case 'command.back':
        return await this.service.back();
      case 'command.appState':
        return await this.service.appState();
      case 'command.keyboard':
        return await this.service.keyboard(request.action);
      case 'command.wait':
        return await this.service.wait(request.text, request.timeoutMs);
      case 'close':
      case 'sessions.close':
        return await this.close();
      default:
        throw new Error(`不支持的移动设备命令：${command}`);
    }
  }

  async close() {
    return await this.service.close();
  }

  async recoverAfterTimeout(): Promise<void> {
    await this.service.close();
  }
}
