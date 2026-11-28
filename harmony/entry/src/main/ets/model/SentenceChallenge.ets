export interface SentenceMove {
  at: number;
  size: number;
}

export interface SentenceGame {
  id: string;
  level?: number;
  status: string;
  text: string;
  invited: boolean;
  myTurn: boolean;
  revision: number;
  last: SentenceMove | null;
  replay?: boolean;
  replacesActiveGame?: boolean;
}

export interface SentenceChallengeResult { game: SentenceGame | null; completed?: number; workCount?: number; total?: number; }
export interface SentenceWorkMove { text: string; at: number; own: boolean; }
export interface SentenceWork { id?: string; level: number; attempt?: number; seed: string; text: string; moves: SentenceWorkMove[]; }
export interface SentenceWorksResult { works: SentenceWork[]; }
export interface SentenceChallengeAction {
  action: string;
  clientId: string;
  id?: string;
  revision?: number;
  level?: number;
  gap: number;
  text: string;
}
