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
  var timer = null;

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

  function draw() {
    if (!st) return;
    var e = st.exercises[st.idx];
    if (!e) return;

    var total = st.idx + 1;
    var sets = Math.max(1, Number(e.sets) || 3);
    var reps = parseInt(e.reps, 10) || 10;
    var perSet = sets * reps;

    var sub;
    if (st.phase === 'intro') sub = '准备';
    else if (st.phase === 'done') sub = '这组练完了';
    else if (st.phase === 'rest') sub = '休息中 · 第 ' + (st.setDone || 1) + ' 组完了';
    else {
      var setNo = Math.min(sets, Math.floor(st.count / reps) + 1);
      var inSet = (st.count % reps) || reps;
      sub = '第 ' + setNo + ' 组 · 第 ' + inSet + ' 下';
    }

    var pct = Math.min(100, Math.round((st.doneCount) / Math.max(1, st.totalCount) * 100));

    mask.innerHTML =
      '<div class="trainmask__top">' +
      '<span class="trainmask__tag">训练中</span>' +
      '<span class="trainmask__pct">' + pct + '%</span>' +
      '<button class="trainmask__quit" type="button" data-tr="quit">退出</button>' +
      '</div>' +
      '<div class="trainmask__body">' +
      '<div class="trainmask__idx">第 ' + total + ' / ' + st.exercises.length + ' 个动作</div>' +
      '<div class="trainmask__name">' + U.esc(e.name) + '</div>' +
      '<div class="trainmask__meta">' + sets + ' 组 × ' + reps + ' 次</div>' +
      '<div class="trainmask__count">' + (st.count || (st.phase === 'intro' ? 5 : '—')) + '</div>' +
      '<div class="trainmask__sub">' + sub + '</div>' +
      '</div>' +
      '<div class="trainmask__foot">' +
      '<button class="btn" type="button" data-tr="pause">' + (st.paused ? '继续' : '暂停') + '</button>' +
      '<button class="btn" type="button" data-tr="skip">跳过这个</button>' +
      '<button class="btn btn--primary" type="button" data-tr="finish">结束训练</button>' +
      '</div>';
  }

  /* ---------------- 流程 ---------------- */

  function startExercise() {
    if (!st) return;
    var e = st.exercises[st.idx];
    if (!e) { finish(); return; }

    st.phase = 'intro';
    st.count = 5;
    st.setDone = 0;
    draw();

    var canRead = !!(DM.voice && DM.voice.canReadAny());
    var seq = [];
    seq.push({ text: '第' + (ORD[st.idx] || (st.idx + 1)) + '个动作', gap: 900 });
    if (DM.voice && DM.voice.hasWord(e.name)) seq.push({ text: e.name, gap: 1300 });
    seq.push({ text: '五秒后开始', gap: 1000 });
    for (var i = 5; i >= 1; i--) seq.push({ text: cnNum(i), gap: 1000, num: i });
    seq.push({ text: '开始', gap: 700 });

    run(seq, 0, function () {
      st.phase = 'work';
      st.count = 1;
      draw();
      countUp();
    });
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
    st.phase = 'rest';
    st.restTotal = restSeconds();
    st.restEnd = Date.now() + st.restTotal * 1000;
    st.count = st.restTotal;
    draw();

    var seq = [];
    seq.push({ text: '第', gap: 200 });
    seq.push({ text: cnNum(st.setDone), gap: 200 });
    seq.push({ text: '组完成，现在休息', gap: 300 });
    run(seq, 0, function () { tickRest(); });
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
    timer = setTimeout(tickRest, 200);
  }

  function countUp() {
    if (!st || st.paused) return;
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

    // 刚做完一整组、后面还有组：进休息
    if (cur % reps === 0 && cur < total) {
      st.setDone = cur / reps;
      timer = setTimeout(rest, nextWait(cnNum(cur), per));
      return;
    }
    timer = setTimeout(countUp, nextWait(cnNum(cur), per));
  }

  /** 下一步等多久：至少等这段音频播完，再按用户节奏留空 */
  function nextWait(text, per) {
    var len = 1.2;
    try { if (DM.voice && DM.voice.lenOf) len = DM.voice.lenOf(text); } catch (e) { /* 用默认 */ }
    var byVoice = Math.round(len * 1000) + 120;
    var byUser = Math.max(1, per) * 1000;
    return Math.max(byVoice, byUser);
  }

  /** 一步播完大概要多久：音频实际长度 + 一点停顿 */
  function stepWait(step) {
    var len = 1.2;
    try { if (DM.voice && DM.voice.lenOf) len = DM.voice.lenOf(step.text); } catch (e) { /* 用默认 */ }
    return Math.max(260, Math.round(len * 1000) + (step.gap || 200));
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
    timer = setTimeout(function () {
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
      clearTimeout(timer);
      if (DM.voice) DM.voice.stop();
    } else {
      // 从当前状态接着走
      if (st.phase === 'work') countUp();
      else if (st.phase === 'rest') tickRest();
      else startExercise();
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
    clearTimeout(timer);
    timer = null;
    if (DM.voice) DM.voice.stop();
    if (mask) {
      mask.classList.remove('is-on');
      mask.innerHTML = '';
    }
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
    isOpen: function () { return !!st; }
  };
})(window);
