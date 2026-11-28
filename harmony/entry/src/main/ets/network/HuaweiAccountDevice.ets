import { authentication } from '@kit.AccountKit';
import { common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { HuaweiAuthorizer, HuaweiChallenge } from '../model/HuaweiAccount';

export class HuaweiAccountDevice implements HuaweiAuthorizer {
  private context: common.UIAbilityContext;
  constructor(context: common.UIAbilityContext) { this.context = context; }
  async authorize(challenge: HuaweiChallenge): Promise<string> {
    const request = new authentication.HuaweiIDProvider().createLoginWithHuaweiIDRequest();
    request.forceLogin = true;
    request.state = challenge.state;
    request.nonce = challenge.nonce;
    request.idTokenSignAlgorithm = authentication.IdTokenSignAlgorithm.RS256;
    try {
      const controller = new authentication.AuthenticationController(this.context);
      const response = await controller.executeRequest(request) as authentication.LoginWithHuaweiIDResponse;
      if (response.state !== challenge.state || !response.data?.idToken) { throw new Error('授权结果不完整，请重新进行华为授权'); }
      return response.data.idToken;
    } catch (error) {
      const code = (error as BusinessError).code;
      if (!code) { throw new Error((error as Error).message || '华为授权暂未完成，请稍后重试'); }
      if (code === authentication.AuthenticationErrorCode.USER_CANCELED) { throw new Error('已取消华为授权，可以重新尝试'); }
      if (code === authentication.AuthenticationErrorCode.NETWORK_ERROR) { throw new Error('华为账号连接失败，请检查手机网络后重试'); }
      if (code === authentication.AuthenticationErrorCode.APP_NOT_AUTHORIZED) { throw new Error('华为账号授权尚未完成，请完成系统授权后重试'); }
      if (code === authentication.AuthenticationErrorCode.ACCOUNT_NOT_LOGGED_IN) { throw new Error('请先在手机系统设置中登录华为账号'); }
      if (code === authentication.AuthenticationErrorCode.PACKAGE_FINGERPRINT_CHECK_ERROR) { throw new Error('应用签名尚未通过华为验证，请更新签名配置后重试'); }
      if (code === authentication.AuthenticationErrorCode.SCOPE_OR_PERMISSION_NOT_REQUESTED) { throw new Error('应用的华为账号能力尚未开通，请完成配置后重试'); }
      throw new Error(code ? `华为授权暂未完成（${code}），请稍后重试` : (error as Error).message || '华为授权暂未完成，请稍后重试');
    }
  }
}
