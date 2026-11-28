import { ConsentAck } from './LegalStore';
export interface HuaweiChallenge { id: string; nonce: string; state: string; expiresAt: number; }
export interface HuaweiProof { challengeId: string; idToken: string; consent?:ConsentAck|null; }
export interface HuaweiBinding { configured: boolean; bound: boolean; boundAt: string | null; }
export interface HuaweiAvailability { configured: boolean; }
export interface HuaweiChallengeBody { purpose: string; currentPassword: string; }
export interface HuaweiResetBody { challengeId: string; idToken: string; username: string; newPassword: string; }
export interface HuaweiAuthorizer { authorize(challenge: HuaweiChallenge): Promise<string>; }
