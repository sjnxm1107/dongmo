/* 冬墨 · 训练进行中（全屏子页面）
 *
 * 从「开始训练」进去，正常导航点不到，只能退出或练完。
 * 中央是当前动作和计数，语音只播当前这个动作，练完自动进下一个。
 */
(function (root) {
  'use strict';
  var DM = root.DM = root.DM || {};
  var U = DM.util;

  var mask = null;
  var st = null;     // 当前训练状态
  var timer = null;      // work / 倒数主循环
  var restTimer = null;  // 休息倒计时（不能和播报共用一个句柄）
  var seqTimer = null;   // 播报队列

  var ORD = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十',
    '十一', '十二', '十三', '十四', '十五'];

  var CN = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  function cnNum(n) {
    n = Math.round(Number(n) || 0);
    if (n <= 0) return '零';
    if (n <= 10) return n === 10 ? '十' : CN[n];
    if (n < 20) return '十' + CN[n % 10];
    if (n < 100) {
      var t = CN[Math.floor(n / 10)] + '十';
      return (n % 10) ? t + CN[n % 10] : t;
    }
    return '一百';
  }

  function say(text, gap, next) {
    if (!st || st.paused) return;
    if (DM.voice) DM.voice.speak(text, { rate: 1.1 });
    timer = setTimeout(next, gap);
  }

  /* ---------------- 视图 ---------------- */

  function ensureMask() {
    if (mask) return mask;
    mask = document.createElement('div');
    mask.className = 'trainmask';
    mask.setAttribute('role', 'dialog');
    mask.setAttribute('aria-label', '训练中');
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-tr]');
      if (!btn) return;
      var act = btn.dataset.tr;
      if (act === 'pause') togglePause();
      else if (act === 'skip') nextExercise(true);
      else if (act === 'finish') finish();
      else if (act === 'quit') quit();
    });
    return mask;
  }

  // 建好之后只更新数值，SVG 的过渡动画才有效果
  var DOM = null;

  function buildDom() {
    mask.innerHTML =
      '<div class="trainmask__top">' +
      '<span class="trainmask__tag">训练中</span>' +
      '<span class="trainmask__plan">今日 <b class="js-plan">0%</b></span>' +
      '<button class="trainmask__quit" type="button" data-tr="quit">退出</button>' +
      '</div>' +
      '<div class="trainmask__body">' +
      '<div class="trainmask__name js-name"></div>' +
      '<div class="trainmask__ringwrap">' +
      '<svg class="tring" viewBox="0 0 260 260" aria-hidden="true">' +
      '<circle class="tring__track" cx="130" cy="130" r="112"></circle>' +
      '<circle class="tring__bar tring__bar--act js-ring-act" cx="130" cy="130" r="112"></circle>' +
      '<circle class="tring__track" cx="130" cy="130" r="92"></circle>' +
      '<circle class="tring__bar tring__bar--set js-ring-set" cx="130" cy="130" r="92"></circle>' +
      '</svg>' +
      '<div class="tring__mid">' +
      '<span class="tring__num js-num">5</span>' +
      '<span class="tring__sub js-sub">准备</span>' +
      '</div>' +
      '</div>' +
      '<div class="trainmask__idx js-idx"></div>' +
      '<div class="trainmask__next js-next"></div>' +
      '</div>' +
      '<div class="trainmask__foot">' +
      '<button class="trainmask__pause js-pause" type="button" data-tr="pause">暂停</button>' +
      '<div class="trainmask__row">' +
      '<button class="trainmask__btn" type="button" data-tr="skip">跳过这个</button>' +
      '<button class="trainmask__btn trainmask__btn--primary" type="button" data-tr="finish">结束训练</button>' +
      '</div>' +
      '</div>';

    DOM = {
      plan: mask.querySelector('.js-plan'),
      name: mask.querySelector('.js-name'),
      act: mask.querySelector('.js-ring-act'),
      set: mask.querySelector('.js-ring-set'),
      num: mask.querySelector('.js-num'),
      sub: mask.querySelector('.js-sub'),
      idx: mask.querySelector('.js-idx'),
      next: mask.querySelector('.js-next'),
      pause: mask.querySelector('.js-pause'),
      lastNum: '',
      actLen: 2 * Math.PI * 112,
      setLen: 2 * Math.PI * 92
    };
  }

  function setArc(el, len, p) {
    if (!el) return;
    p = Math.max(0, Math.min(1, p));
    el.style.strokeDasharray = len;
    el.style.strokeDashoffset = len * (1 - p);
  }

  function draw() {
    if (!st) return;
    var e = st.exercises[st.idx];
    if (!e) return;
    if (!DOM) buildDom();

    var sets = Math.max(1, Number(e.sets) || 3);
    var reps = parseInt(e.reps, 10) || 10;
    var total = sets * reps;

    var sub, num;
    if (st.phase === 'intro') {
      sub = '准备';
      num = st.count;
    } else if (st.phase === 'rest') {
      sub = '休息 · 第 ' + (st.setDone || 1) + ' 组完了';
      num = st.count;
    } else if (st.phase === 'done') {
      sub = '这个动作练完了';
      num = '✓';
    } else {
      var setNo = Math.min(sets, Math.floor((st.count - 1) / reps) + 1);
      var inSet = ((st.count - 1) % reps) + 1;
      sub = '第 ' + setNo + ' 组 · 第 ' + inSet + ' 下';
      num = st.count;
    }

    var actPct, setPct;
    if (st.phase === 'intro') {
      actPct = 0; setPct = 0;
    } else if (st.phase === 'rest') {
      actPct = ((st.setDone || 1) * reps) / total;
      setPct = 1;
    } else if (st.phase === 'done') {
      actPct = 1; setPct = 1;
    } else {
      // 跟着屏幕上的数字走：念到第 5 下，两条环都走到第 5 下
      actPct = st.count / total;
      setPct = (((st.count - 1) % reps) + 1) / reps;
    }

    var planPct = (st.doneCount + (st.phase === 'work' ? st.count - 1 : 0)) /
      Math.max(1, st.totalCount) * 100;

    DOM.name.textContent = e.name;
    DOM.sub.textContent = sub;
    DOM.idx.textContent = '第 ' + (st.idx + 1) + ' / ' + st.exercises.length +
      ' 个动作 · ' + sets + ' 组 × ' + reps + ' 次';
    var nx = st.exercises[st.idx + 1];
    DOM.next.textContent = nx ? ('下一个动作：' + nx.name) :
      (st.exercises.length > 1 ? '最后一个动作' : '');
    DOM.plan.textContent = Math.min(100, Math.max(0, Math.round(planPct))) + '%';
    DOM.pause.textContent = st.paused ? '继续' : '暂停';

    if (DOM.lastNum !== String(num)) {
      DOM.lastNum = String(num);
      DOM.num.textContent = num;
      DOM.num.classList.remove('is-pop');
      void DOM.num.offsetWidth;
      DOM.num.classList.add('is-pop');
    }

    setArc(DOM.act, DOM.actLen, actPct);
    setArc(DOM.set, DOM.setLen, setPct);
  }

  /* ---------------- 流程 ---------------- */

  function startExercise() {
    if (!st) return;
    if (root.console) console.log('[train] startExercise idx=' + st.idx);
    var e = st.exercises[st.idx];
    if (!e) { finish(); return; }

    st.phase = 'intro';
    st.count = 5;
    st.setDone = 0;
    draw();

    var canRead = !!(DM.voice && DM.voice.canReadAny());
    var seq = [];
    seq.push({ text: '第' + (ORD[st.idx] || (st.idx + 1)) + '个动作', gap: 200 });
    if (DM.voice && DM.voice.hasWord(e.name)) seq.push({ text: e.name, gap: 200 });
    seq.push({ text: '五秒后开始', gap: 200 });

    run(seq, 0, function () { startCountdown(5); });
  }

  /** 五秒倒数：屏幕和语音同一个数，每秒一个 */
  function startCountdown(n) {
    if (!st || st.paused) return;
    if (n <= 0) {
      st.phase = 'work';
      st.count = 1;
      draw();
      if (DM.voice) DM.voice.speak('开始', { rate: 1.05 });
      timer = setTimeout(countUp, 800);
      return;
    }
    st.count = n;
    draw();
    if (DM.voice) DM.voice.speak(cnNum(n), { rate: 1.05 });
    timer = setTimeout(function () { startCountdown(n - 1); }, 1000);
  }

  function restSeconds() {
    try {
      var s = DM.store.get('settings');
      var v = Number(s && s.restSec);
      return v > 0 ? Math.min(600, v) : 60;
    } catch (e) { return 60; }
  }

  /** 一组做完：报「第 X 组完成，现在休息」，按真实时间倒计时，到 0 开下一组 */
  function rest() {
    if (!st || st.paused) return;
    if (root.console) console.log('[train] rest setDone=' + st.setDone);
    st.phase = 'rest';
    st.restTotal = restSeconds();
    st.restEnd = Date.now() + st.restTotal * 1000;
    st.restLeftMs = null;
    st.count = st.restTotal;
    draw();

    var seq = [];
    seq.push({ text: '第', gap: 200 });
    seq.push({ text: cnNum(st.setDone), gap: 200 });
    seq.push({ text: '组完成，现在休息', gap: 200 });
    run(seq, 0, function () { });
    tickRest();
  }

  function tickRest() {
    if (!st || st.paused) return;
    var leftMs = st.restEnd - Date.now();
    var left = Math.max(0, Math.ceil(leftMs / 1000));

    if (left !== st.count) {
      st.count = left;
      // 剩 5 秒开始逐秒提示，播报按整秒触发，不拖慢倒计时
      if (left > 0 && left <= 5 && DM.voice) {
        DM.voice.playWord(left === 5 ? '还有五秒' : cnNum(left));
      }
      draw();
    }

    if (leftMs <= 0) {
      st.phase = 'work';
      st.count = 1;
      draw();
      if (DM.voice) DM.voice.playWord('开始');
      timer = setTimeout(countUp, 900);
      return;
    }
    restTimer = setTimeout(tickRest, 200);
  }

  function countUp() {
    if (!st || st.paused) return;
    if (root.console) console.log('[train] countUp', st.count, st.phase);
    var e = st.exercises[st.idx];
    var sets = Math.max(1, Number(e.sets) || 3);
    var reps = parseInt(e.reps, 10) || 10;
    var total = sets * reps;
    var per = Math.max(1, Number(e.per) || Number(settingsGap()) || 3);

    if (st.count > total) {
      // 这个动作做完
      if (DM.voice) DM.voice.playWord('完成');
      st.doneCount += total;
      st.phase = 'done';
      draw();
      timer = setTimeout(function () { nextExercise(false); }, 1200);
      return;
    }

    // 屏幕和语音必须是同一个数
    draw();
    if (DM.voice) DM.voice.playWord(cnNum(st.count));

    var cur = st.count;
    st.count++;

    // 刚做完一整组：还有下一组才休息，最后一组直接算这个动作完成
    // 按「组内第几下」判断，不能看总次数能不能被 reps 整除
    // （第二组 count 又从 1 开始，总数整除会在每组都命中一次）
    if (((cur - 1) % reps) === (reps - 1)) {
      var nextSet = (st.setDone || 0) + 1;
      if (nextSet < sets) {
        st.setDone = nextSet;
        timer = setTimeout(rest, nextWait(cnNum(cur), per));
        return;
      }
    }
    timer = setTimeout(countUp, nextWait(cnNum(cur), per));
  }

  /** 一句话大约播多久：TTS 按字数，内置音频按文件时长 */
  function vLen(text) {
    var len = 1.2;
    try {
      if (DM.voice && DM.voice.estLen) len = DM.voice.estLen(text);
      else if (DM.voice && DM.voice.lenOf) len = DM.voice.lenOf(text);
    } catch (e) { /* 用默认 */ }
    return len;
  }

  /** 下一步等多久：至少等这段播完，再按用户节奏留空 */
  function nextWait(text, per) {
    var byVoice = Math.round(vLen(text) * 1000) + 120;
    var byUser = Math.max(1, per) * 1000;
    return Math.max(byVoice, byUser);
  }

  /** 一步播完大概要多久：音频实际长度 + 一点停顿 */
  function stepWait(step) {
    return Math.max(260, Math.round(vLen(step.text) * 1000) + (step.gap || 200));
  }

  function settingsGap() {
    try {
      var s = DM.store.get('settings');
      return s && s.speakGap ? s.speakGap : 3;
    } catch (e) { return 3; }
  }

  function run(seq, i, done) {
    if (!st || st.paused) return;
    if (i >= seq.length) { done(); return; }
    seqTimer = setTimeout(function () {
      if (!st || st.paused) return;
      if (seq[i].num) { st.count = seq[i].num; draw(); }
      if (DM.voice) DM.voice.speak(seq[i].text, { rate: 1.1 });
      run(seq, i + 1, done);
    }, i === 0 ? 0 : seq[i - 1].gap);
  }

  function nextExercise(skipped) {
    if (!st) return;
    if (skipped) {
      var e = st.exercises[st.idx];
      var sets = Math.max(1, Number(e.sets) || 3);
      var reps = parseInt(e.reps, 10) || 10;
      st.doneCount += sets * reps;
    }
    st.idx++;
    if (st.idx >= st.exercises.length) { finish(); return; }
    startExercise();
  }

  function togglePause() {
    if (!st) return;
    st.paused = !st.paused;

    if (st.paused) {
      clearTimeout(timer); timer = null;
      clearTimeout(restTimer); restTimer = null;
      clearTimeout(seqTimer); seqTimer = null;
      // 休息是按绝对时间算的，暂停得先把剩余时间扣下来，否则一按就归零
      if (st.phase === 'rest' && st.restEnd) {
        st.restLeftMs = Math.max(0, st.restEnd - Date.now());
      }
      if (DM.voice) DM.voice.stop();
      draw();
      return;
    }

    // 继续：按当前阶段接上，不从头重来
    if (st.phase === 'rest') {
      st.restEnd = Date.now() + (typeof st.restLeftMs === 'number' ? st.restLeftMs : restSeconds() * 1000);
      tickRest();
    } else if (st.phase === 'work') {
      countUp();
    } else if (st.phase === 'done') {
      // 动作已经练完，接着往下走
      timer = setTimeout(function () { nextExercise(false); }, 700);
    } else {
      // 准备阶段暂停过：从当前这个数接着倒数
      if (st.phase === 'intro') {
        startCountdown(st.count || 5);
      } else {
        st.phase = 'work';
        st.count = 1;
        draw();
        if (DM.voice) DM.voice.speak('开始', { rate: 1.05 });
        timer = setTimeout(countUp, 900);
      }
    }
    draw();
  }

  /* ---------------- 对外 ---------------- */

  function start(workout) {
    if (st) return;
    var exs = (workout && workout.exercises) || [];
    if (!exs.length) { DM.ui.toast('今天没有要练的动作'); return; }

    ensureMask();
    st = {
      exercises: exs,
      idx: 0,
      count: 0,
      phase: 'intro',
      setDone: 0,
      paused: false,
      startedAt: Date.now(),
      doneCount: 0,
      totalCount: exs.reduce(function (n, e) {
        var sets = Math.max(1, Number(e.sets) || 3);
        var reps = parseInt(e.reps, 10) || 10;
        return n + sets * reps;
      }, 0)
    };
    mask.classList.add('is-on');
    document.body.classList.add('is-training');
    startExercise();
  }

  function close() {
    clearTimeout(timer); timer = null;
    clearTimeout(restTimer); restTimer = null;
    clearTimeout(seqTimer); seqTimer = null;
    if (DM.voice) DM.voice.stop();
    if (mask) {
      mask.classList.remove('is-on');
      mask.innerHTML = '';
    }
    DOM = null;
    document.body.classList.remove('is-training');
    st = null;
  }

  /** 练完了：记一条打卡，关掉界面 */
  function finish() {
    if (!st) return;
    var st2 = st;
    close();

    try {
      var mins = Math.max(1, Math.round((Date.now() - st2.startedAt) / 60000));
      var d = new Date();
      var log = {
        id: U.uid('l'),
        date: U.todayStr(),
        weekday: DM.logic.dayIndex(d),
        label: '',
        exercises: st2.exercises.map(function (e) {
          return { name: e.name, sets: e.sets, reps: e.reps, weight: null, done: true };
        }),
        minutes: mins,
        note: '',
        completedAt: U.nowIso()
      };
      var f = DM.store.get('fitness');
      f.logs.push(log);
      DM.store.save('fitness');
      DM.ui.toast('练完了，记了 ' + mins + ' 分钟');
      if (DM.page.fitness && DM.page.fitness.render) DM.page.fitness.render();
      if (DM.page.home && DM.page.home.render) DM.page.home.render();
    } catch (e) {
      DM.ui.toast('记录没存上');
    }
  }

  function quit() {
    if (!st) return;
    var wasPaused = st.paused;
    st.paused = true;
    clearTimeout(timer);
    if (DM.voice) DM.voice.stop();
    DM.ui.confirm({
      title: '退出训练',
      text: '这次不记录，确定退出？',
      okText: '退出'
    }).then(function (ok) {
      if (ok) { close(); return; }
      st.paused = wasPaused;
      if (!st.paused) { if (st.phase === 'work') countUp(); else startExercise(); }
      draw();
    });
  }

  DM.training = {
    start: start,
    finish: finish,
    close: close,
    isOpen: function () { return !!st; },
    _st: function () { return st; }
  };
})(window);
