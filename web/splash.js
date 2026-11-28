(() => {
  'use strict';
  const splash = document.getElementById('brand-splash');
  if (!splash) return;
  const device = splash.parentElement, app = document.getElementById('app'), modal = document.getElementById('modal-root');
  const mark = splash.querySelector('.splash-icon'), word = splash.querySelector('.splash-wordmark');
  const blue = document.getElementById('splash-blue-half'), purple = document.getElementById('splash-purple-half');
  const one = document.getElementById('splash-quote-one'), two = document.getElementById('splash-quote-two');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = value => Math.max(0, Math.min(1, value));
  const smooth = value => { const p = clamp(value); return p*p*(3-2*p); };
  let frame = 0, deadline = 0, start = null, finished = false;
  const duration = () => reduced.matches ? 600 : 3920;
  function finish() {
    if (finished) return;
    finished = true; cancelAnimationFrame(frame); clearTimeout(deadline);
    document.removeEventListener('visibilitychange', resume); window.removeEventListener('pagehide', finish);
    document.removeEventListener('keydown', guardFocus, true); reduced.removeEventListener('change', setMotion);
    if (app) app.inert = false; if (modal) modal.inert = false;
    device.classList.remove('is-booting','is-entering'); splash.remove();
    document.dispatchEvent(new Event('typair:splash-finished'));
  }
  function paint(elapsed) {
    const reduce = reduced.matches, unit = 1024/140;
    const shift = reduce ? 0 : 15*smooth((elapsed-2000)/800);
    blue.setAttribute('transform',`translate(${-shift*unit} ${-shift*unit})`);
    purple.setAttribute('transform',`translate(${shift*unit} ${shift*unit})`);
    const pulse = begins => reduce || elapsed < begins || elapsed > begins+620 ? 0 : 4.8*Math.sin(Math.PI*(elapsed-begins)/620)**2*unit;
    one.setAttribute('transform',`translate(${-pulse(100)} ${-pulse(100)})`);
    two.setAttribute('transform',`translate(${pulse(700)} ${pulse(700)})`);
    const travel = reduce ? 0 : smooth((elapsed-2800)/860);
    const width = splash.clientWidth, height = splash.clientHeight;
    const initialWidth = Math.min(160,width*.36,height*.22);
    const initialX = (width-initialWidth)/2, initialY = height*.8845-initialWidth*176/498;
    const target = app?.querySelector('.auth-brand .brand-wordmark,.home-wordmark');
    const targetBox = target?.getBoundingClientRect(), box = splash.getBoundingClientRect();
    const targetX = targetBox?.width ? targetBox.left-box.left : 24;
    const targetY = targetBox?.width ? targetBox.top-box.top : 45;
    const targetWidth = targetBox?.width || 58;
    word.style.cssText = `left:${initialX+(targetX-initialX)*travel}px;top:${initialY+(targetY-initialY)*travel}px;width:${initialWidth+(targetWidth-initialWidth)*travel}px;bottom:auto;transform:none`;
    mark.style.opacity = String(reduce ? 1 : 1-smooth((elapsed-2800)/360));
    const entering = reduce ? 450 : 3660, fade = reduce ? 150 : 260;
    device.classList.toggle('is-entering',elapsed>=entering);
    splash.style.opacity = String(1-smooth((elapsed-entering)/fade));
    splash.dataset.phase = elapsed < 2000 ? 'revealing' : elapsed < 2800 ? 'opening' : elapsed < entering ? 'traveling' : 'entering';
    splash.dataset.elapsed = elapsed.toFixed(1); splash.dataset.shift = shift.toFixed(3); splash.dataset.travel = travel.toFixed(4);
  }
  function scheduleDeadline() {clearTimeout(deadline);if(start!==null)deadline=setTimeout(finish,Math.max(0,duration()-(performance.now()-start))+40);}
  function tick(now) {
    if(finished)return;
    if(start===null){start=now;scheduleDeadline();}
    const elapsed=Math.max(0,now-start);
    if(elapsed>=duration()){finish();return;}
    try{paint(elapsed);}catch{finish();return;}
    frame=requestAnimationFrame(tick);
  }
  function resume(){if(document.visibilityState!=='visible'||finished)return;cancelAnimationFrame(frame);tick(performance.now());}
  function setMotion(){scheduleDeadline();if(start!==null)resume();}
  function guardFocus(event){if(event.key==='Tab')event.preventDefault();}
  try{
    document.addEventListener('keydown',guardFocus,true);document.addEventListener('visibilitychange',resume);
    window.addEventListener('pagehide',finish,{once:true});reduced.addEventListener('change',setMotion);
    paint(0);frame=requestAnimationFrame(tick);
  }catch{finish();}
})();
