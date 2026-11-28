import { randomUUID } from 'node:crypto';

const target = 30;
const seeds = [
  '我看月亮','你推开窗','猫趴在门口','街上起风了','奶奶煮汤','我捡到树叶','雨停了','我们去散步','小狗甩尾巴','灯亮起来了',
  '车到了','我忘带钥匙','你递给我一把伞','面包出炉了','我们等日出','我听见鸟鸣','他翻开一本书','桌上有一封信','窗外下雪了','我们找到一条小路',
  '海浪拍着岸','山里有雾','河水向东流','岛上有座灯塔','我沿着铁轨走','桥下有人划船','风吹动麦田','天边挂着彩虹','我们在车站道别','一只鹿跑进树林',
  '他没有敲门','我等一句回答','你笑了','那张照片还在','我又回到这里','今天有人想起我','她打包了两杯咖啡','我写了一张纸条','你说慢慢来','我把灯留到很晚',
  '邮差来自未来','月亮掉进池塘','云朵住在抽屉','我坐上纸飞机','门后是一片海','影子先我回家','风把钟吹慢了','鲸鱼飞过屋顶','星星寄来回信','我们写完最后一句'
];
const emptyCourse = () => ({ game: null, works: [] });
const completedLevels = course => new Set(course.works.map(work => work.level)).size;

export function createSentenceChallenge({ db, query, run, transaction, isRoom, authenticate, requireCommunication, memberIds, liveConnections, sendEvent, communicationAllowed, readBody, fail, ok }) {
  const invites = new Map();
  const rooms = new Map();
  db.exec(`
    CREATE TABLE IF NOT EXISTS sentence_courses (
      conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
      state_json TEXT NOT NULL
    )
  `);

  function load(id) {
    if (isRoom(id)) return rooms.get(id) || emptyCourse();
    const row = query('SELECT state_json FROM sentence_courses WHERE conversation_id=?',id);
    return row ? JSON.parse(row.state_json) : emptyCourse();
  }

  function save(id, course) {
    if (isRoom(id)) { rooms.set(id, course); return; }
    run('INSERT INTO sentence_courses(conversation_id,state_json) VALUES(?,?) ON CONFLICT(conversation_id) DO UPDATE SET state_json=excluded.state_json', id, JSON.stringify(course));
  }

  function notify(id) {
    for (const connection of liveConnections(id)) sendEvent(connection,'challenge.changed',{conversationId:id});
  }

  function removeExpired(id, invite) {
    if (!invite || invite.expiresAt > Date.now()) return false;
    invites.delete(id);
    notify(id);
    return true;
  }

  function snapshot(course, game, user) {
    return {
      total: seeds.length,
      completed: completedLevels(course),
      workCount: course.works.length,
      game: game ? {
        id: game.id, status: game.status, text: game.text, level:game.level, revision: game.revision, last: game.last,
        invited: game.status === 'pending' && game.to === user, myTurn: game.turn === user,
        ...(game.replay ? {replay:true} : {}),
        ...(game.status === 'pending' && course.game?.status === 'playing' ? {replacesActiveGame:true} : {})
      } : null
    };
  }

  function records(course, user) {
    const attempts = new Map();
    return { works: course.works.map(({id, level, seed, text, moves, from}) => {
      const attempt = (attempts.get(level) || 0) + 1;
      attempts.set(level, attempt);
      return {
        id:id || `level-${level}`, level, attempt, seed, text,
        moves: moves.map((move, index) => ({text:move.text, at:move.at, own:index % 2 === (from === user ? 0 : 1)}))
      };
    }) };
  }

  function createGame(level, from, to, status) {
    if (level > seeds.length) fail(409,'CHALLENGE_COMPLETE','50 关已经全部通关');
    const seed = seeds[level-1];
    return { level, seed, text:seed, from, to, turn:from, moves:[], status, revision:0, id:randomUUID(), last:null };
  }

  function storeInvite(id, game) {
    invites.set(id,{...game, expiresAt:Date.now()+120_000});
    return game;
  }

  function mutate(id, user, peer, body) {
    const course = load(id), invite = invites.get(id);
    let game = !removeExpired(id,invite) && invite || course.game;
    const action = body?.action;
    const next = action === 'next' || action === 'start' && game?.status === 'won';
    if (action === 'start' && !next) {
      if (game) fail(409,'CHALLENGE_EXISTS','本页已有一局扩写');
      game = storeInvite(id,createGame(completedLevels(course)+1,user,peer,'pending'));
    } else {
      if (!game || (action !== 'start' && (body.id !== game.id || body.revision !== game.revision))) {
        fail(409,'CHALLENGE_CHANGED','这局扩写已更新，请再试一次');
      }
      if (action === 'replay') {
        if (game.status === 'pending') fail(409,'CHALLENGE_EXISTS','正在等待邀请结果');
        if (!Number.isInteger(body.level) || !course.works.some(work => work.level === body.level)) {
          fail(409,'CHALLENGE_LOCKED','可以重玩已经通关的关卡');
        }
        game = storeInvite(id,{...createGame(body.level,user,peer,'pending'), replay:true});
      } else if (next && game.replay && (game.status === 'playing' || game.status === 'won')) {
        game = storeInvite(id,createGame(completedLevels(course)+1,user,peer,'pending'));
      } else if (next && game.status === 'won') {
        game = createGame(completedLevels(course)+1,peer,user,'playing');
        course.game = game;
        save(id,course);
      } else if (action === 'decline' && game.status === 'pending') {
        invites.delete(id);
        game = course.game;
      } else if (action === 'accept' && game.status === 'pending' && game.to === user) {
        const { expiresAt, ...accepted } = game;
        game = {...accepted, status:'playing', revision:accepted.revision+1};
        course.game = game;
        save(id,course);
        invites.delete(id);
      } else if (action === 'turn' && game.status === 'playing' && game.turn === user) {
        const chars = Array.from(game.text), gap = body.gap;
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!/^\p{Script=Han}{1,2}$/u.test(text)) fail(400,'CHALLENGE_TEXT','每次可补 1～2 个汉字');
        if (!Number.isInteger(gap) || gap < 0 || gap > chars.length) fail(400,'CHALLENGE_GAP','请重新选择插入位置');
        const extra = Array.from(text);
        chars.splice(gap,0,...extra);
        const won = chars.length >= target;
        game = {
          ...game, text:chars.join(''), revision:game.revision+1, moves:[...game.moves,{text,at:gap}],
          last:{at:gap,size:extra.length}, status:won?'won':'playing', turn:won?'':peer
        };
        course.game = game;
        if (won) {
          const {id:workId, level, seed, text, moves, from} = game;
          course.works.push({id:workId, level, seed, text, moves, from});
        }
        save(id,course);
      } else {
        fail(409,'CHALLENGE_TURN','当前还不能进行这一步');
      }
    }
    return snapshot(course,game,user);
  }

  async function route(request, response, url, auth) {
    const match = /^\/api\/conversations\/([^/]+)\/sentence-challenge(\/works)?$/.exec(url.pathname);
    if (!match || !['GET','POST'].includes(request.method) || (match[2] && request.method !== 'GET')) return false;
    const id = match[1], user = auth.userId;
    requireCommunication(id,user);
    if (request.method === 'GET') {
      const course = load(id), invite = invites.get(id);
      ok(response,match[2] ? records(course,user) : snapshot(course,!removeExpired(id,invite) && invite || course.game,user));
      return true;
    }

    const body = await readBody(request);
    authenticate(request);
    requireCommunication(id,user);
    const peer = memberIds(id).find(member => member !== user);
    const here = liveConnections(id,user).some(connection => connection.clientId === body?.clientId && connection.tokenHash === auth.tokenHash);
    if (!here || !peer) fail(409,'CHALLENGE_AWAY','请在实时聊天页操作');
    if (body?.action !== 'decline' && !liveConnections(id,peer).length) fail(409,'CHALLENGE_AWAY','等对方回到同页就可以继续');
    const result = isRoom(id) ? mutate(id,user,peer,body) : transaction(() => mutate(id,user,peer,body));
    notify(id);
    ok(response,result);
    return true;
  }

  function sweep() {
    for (const [id, invite] of invites) {
      if (!communicationAllowed(invite.from,invite.to)) invites.delete(id);
      else removeExpired(id,invite);
    }
  }

  function forget(id) { invites.delete(id); rooms.delete(id); }
  function removeAccount(user) {
    run('DELETE FROM sentence_courses WHERE conversation_id IN (SELECT conversation_id FROM members WHERE user_id=?)',user);
    for (const [id,invite] of invites) if (invite.from === user || invite.to === user) invites.delete(id);
  }

  return { route, sweep, forget, removeAccount };
}
