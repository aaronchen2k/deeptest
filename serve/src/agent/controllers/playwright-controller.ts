import type { RunnerRequest } from '../lib/request.ts';
import {
  PlaywrightService,
  type PlaywrightOperations,
} from '../services/playwright-service.ts';

export class PlaywrightController {
  private readonly service: PlaywrightOperations;

  constructor(service: PlaywrightOperations = new PlaywrightService()) {
    this.service = service;
  }

  async handle(request: RunnerRequest): Promise<unknown> {
    const command = request.command;
    switch (command) {
      case 'launch':
        return await this.service.launch(request);
      case 'close':
        return await this.close();
      case 'observe':
        return await this.service.observe(request.script);
      case 'probe':
        return await this.service.probe(request.script);
      case 'snapshot':
        return await this.service.snapshot(request);
      case 'screenshot':
        return await this.service.screenshot(request.fullPage === true);
      case 'navigate':
        return await this.service.navigate(request.url);
      case 'setMocks':
        return await this.service.setMocks(request);
      case 'clearMocks':
        return await this.service.clearMocks();
      case 'network':
        return await this.service.network();
      case 'resetPage':
        return await this.service.resetPage();
      case 'installRecorder':
        return await this.service.installRecorder(request.script);
      case 'drainRecordedEvents':
        return await this.service.drainRecordedEvents(request.script);
      case 'currentPage':
        return await this.service.currentPage();
      case 'capture.evidence':
        return await this.service.captureEvidence(request);
      case 'extract':
        return await this.service.extract(request);
      case 'execute':
        return await this.service.execute(request);
      default:
        throw new Error(`不支持的浏览器命令：${command}`);
    }
  }

  async close() {
    return await this.service.close();
  }

  async recoverAfterTimeout(): Promise<void> {
    await this.service.forceClose();
  }
}
