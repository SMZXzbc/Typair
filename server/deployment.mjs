export function deploymentConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const value = env.PUBLIC_ORIGIN || '';
  let publicOrigin = '';
  if (value) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('PUBLIC_ORIGIN 必须是完整 HTTPS 域名，不能包含路径或凭据');
    publicOrigin = url.origin;
  }
  if (production && (!publicOrigin || env.TRUST_PROXY !== '1')) throw new Error('生产模式需要 PUBLIC_ORIGIN=https://你的域名 及 TRUST_PROXY=1，请通过 HTTPS 反向代理访问');
  return { production, publicOrigin };
}
