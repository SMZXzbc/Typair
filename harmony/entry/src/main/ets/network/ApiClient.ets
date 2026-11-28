import { http } from '@kit.NetworkKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { Envelope, ServerEvent } from '../model/Models';
import { ServiceEndpoint } from './ServiceEndpoint';
import { legal } from '../model/LegalStore';
interface RequestHeaders { 'Content-Type': string; 'X-Typair-Client': string; Authorization?: string; }
export class ApiFailure extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) { super(message); this.status=status; this.code=code; }
}

function transportFailure(error: Error): Error {
  const failure = error as BusinessError;
  if (typeof failure.code !== 'number' || failure.code < 2300000 || failure.code > 2300999) { return error; }
  const code = failure.code;
  // Only record the platform error code; request data and credentials stay private.
  console.error(`[TypairNet] transport failed (${code})`);
  let message = '网络连接未完成，请稍后重试';
  if (code === 2300006) { message = '服务地址解析失败，请切换网络后重试'; }
  else if (code === 2300007) { message = '暂时无法连接服务，请检查网络后重试'; }
  else if (code === 2300028) { message = '连接服务超时，请稍后重试'; }
  else if (code === 2300060) { message = '服务器证书验证失败，请更新应用或联系支持'; }
  return new ApiFailure(`${message}（${code}）`, 0, `NETWORK_${code}`);
}

// Each client has an independent SSE stream and in-memory bearer token.
export class ApiClient {
  baseURL: string = ServiceEndpoint.origin;
  token: string = '';
  clientId: string = util.generateRandomUUID();
  private stream: http.HttpRequest | null = null;
  private streamEpoch: number = 0;
  private retryTimer: number = -1;
  private stopped: boolean = true;
  private scoped: Map<string, Set<http.HttpRequest>> = new Map();
  cancelScope(scope: string): void { const requests = this.scoped.get(scope); this.scoped.delete(scope); requests?.forEach((request: http.HttpRequest) => { try { request.destroy(); } catch (_) {} }); }

  onEvent: (event: ServerEvent) => void = () => {};
  onConnection: (connected: boolean) => void = () => {};
  onUnauthorized: () => void = () => {};
  onAccessRequired: (code: string) => void = (_code: string) => {};

  async request<T>(path: string, method: http.RequestMethod = http.RequestMethod.GET, body: string = '', scope: string = ''): Promise<T> {
    if (ServiceEndpoint.production && this.baseURL !== ServiceEndpoint.origin) { throw new Error('正式版本仅连接已配置的 HTTPS 服务'); }
    if(ServiceEndpoint.production && !legal.accepted){throw new Error('请先阅读并同意隐私政策和用户协议');}
    const request = http.createHttp();
    const bearer = this.token;
    if (scope) { let requests = this.scoped.get(scope); if (!requests) { requests = new Set<http.HttpRequest>(); this.scoped.set(scope, requests); } requests.add(request); }
    try {
      const headers: RequestHeaders = { 'Content-Type': 'application/json', 'X-Typair-Client': 'harmonyos' };
      if (this.token) { headers.Authorization = `Bearer ${this.token}`; }
      const response = await request.request(`${this.baseURL}/api${path}`, {
        method: method,
        header: headers,
        extraData: body,
        expectDataType: http.HttpDataType.STRING,
        connectTimeout: scope==='knock'?1000:scope==='room'?1500:scope==='draft'?1500:scope==='sticker'?1500:8000, readTimeout: scope==='knock'?1800:scope==='room'?2500:scope==='draft'?2000:scope==='sticker'?2500:12000, usingCache: false
      });
      const result = JSON.parse(response.result as string) as Envelope<T>;
      if (response.responseCode < 200 || response.responseCode >= 300 || result.error) {
        if(response.responseCode===403 && bearer && bearer===this.token && ['IDENTITY_REQUIRED','ACCOUNT_RESTRICTED','ACCOUNT_SUSPENDED'].includes(result.error?.code || '')){this.onAccessRequired(result.error?.code || '');}
        if (response.responseCode === 401 && bearer && bearer === this.token && !path.startsWith('/auth/')) { this.onUnauthorized(); }
        throw new ApiFailure(result.error ? result.error.message : `请求失败 (${response.responseCode})`, response.responseCode, result.error?.code || 'HTTP_ERROR');
      }
      return result.data as T;
    } catch (error) { throw transportFailure(error as Error); }
    finally { this.scoped.get(scope)?.delete(request); try { request.destroy(); } catch (_) {} }
  }

  async binary(path: string, content: ArrayBuffer | null = null, mime: string = 'image/jpeg', scope: string = ''): Promise<ArrayBuffer> {
    if (ServiceEndpoint.production && this.baseURL !== ServiceEndpoint.origin) { throw new Error('正式版本仅连接已配置的 HTTPS 服务'); }
    if(ServiceEndpoint.production && !legal.accepted){throw new Error('请先阅读并同意隐私政策和用户协议');}
    const request = http.createHttp();
    if (scope) { let requests=this.scoped.get(scope);if(!requests){requests=new Set<http.HttpRequest>();this.scoped.set(scope,requests);}requests.add(request); }
    try {
      const response = await request.request(`${this.baseURL}/api${path}`, {
        method: content ? http.RequestMethod.POST : http.RequestMethod.GET,
        header: { 'Content-Type': mime, 'Authorization': `Bearer ${this.token}` },
        extraData: content || '', expectDataType: http.HttpDataType.ARRAY_BUFFER,
        connectTimeout: 8000, readTimeout: 30000, usingCache: false
      });
      if (response.responseCode < 200 || response.responseCode >= 300) {
        throw new Error(`图片读取或上传失败 (${response.responseCode})`);
      }
      return response.result as ArrayBuffer;
    } catch (error) { throw transportFailure(error as Error); }
    finally { this.scoped.get(scope)?.delete(request); request.destroy(); }
  }

  connect(): void {
    this.stop();
    this.stopped = false;
    this.openStream();
  }

  private openStream(): void {
    if (ServiceEndpoint.production && this.baseURL !== ServiceEndpoint.origin) { this.stop(); this.onConnection(false); return; }
    if (this.stopped || !this.token || ServiceEndpoint.production && !legal.accepted) { return; }
    const epoch = ++this.streamEpoch;
    const request = http.createHttp();
    this.stream = request;
    const decoder = util.TextDecoder.create('utf-8');
    let buffer: string = '';
    request.on('dataReceive', (chunk: ArrayBuffer) => {
      if (this.stopped || epoch !== this.streamEpoch) { return; }
      buffer += decoder.decodeToString(new Uint8Array(chunk), { stream: true });
      buffer = buffer.replace(/\r\n/g, '\n');
      let end = buffer.indexOf('\n\n');
      while (end >= 0) {
        const frame = buffer.substring(0, end);
        buffer = buffer.substring(end + 2);
        const json = frame.split('\n').filter((line: string) => line.startsWith('data:')).map((line: string) => line.substring(5).trimStart()).join('\n');
        if (json) {
          try {
            const event = JSON.parse(json) as ServerEvent;
            if (event.type === 'connected') { this.onConnection(true); }
            this.onEvent(event);
          } catch (_) { /* Ignore malformed frames; never log message bodies or bearer tokens. */ }
        }
        end = buffer.indexOf('\n\n');
      }
      if (buffer.length > 262144) { this.reconnect(epoch); }
    });
    request.on('dataEnd', () => { this.reconnect(epoch); });
    request.requestInStream(`${this.baseURL}/api/events?clientId=${encodeURIComponent(this.clientId)}`, {
      method: http.RequestMethod.GET,
      header: { 'Authorization': `Bearer ${this.token}`, 'Accept': 'text/event-stream' },
      usingCache: false, connectTimeout: 8000, readTimeout: 60000
    }).then((code: number) => {
      if (this.stopped || epoch !== this.streamEpoch) { return; }
      if (code === 401) { this.stop(); this.onUnauthorized(); }
      else if (code !== 200) { this.reconnect(epoch); }
    })
      .catch(() => { this.reconnect(epoch); });
  }

  private reconnect(epoch: number): void {
    if (this.stopped || epoch !== this.streamEpoch) { return; }
    ++this.streamEpoch;
    this.stream?.destroy();
    this.stream = null;
    this.onConnection(false);
    this.retryTimer = setTimeout(() => { this.retryTimer = -1; this.openStream(); }, 1800);
  }

  stop(): void {
    this.stopped = true;
    ++this.streamEpoch;
    if (this.retryTimer >= 0) { clearTimeout(this.retryTimer); this.retryTimer = -1; }
    this.stream?.destroy();
    this.stream = null;
    this.onConnection(false);
  }
}
