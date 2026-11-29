// Shared deterministic initiative policy for desktop and Android.
function createProactiveController({ settings, observation, blocked, generate, deliver, history = () => [], now = Date.now, onError = () => {} }) {
  let active = null, task = null, pausedUntil = 0, lastCheck = null, lastInteraction = now(), stableKey = '', stableSince = now();
  let lastTopic = '', lastSpoken = 0, lastEvaluatedKey = '', lastOutcome = '', checks = 0, spoken = 0;
  const unansweredLimit = 2;
  let unanswered = 0, replyEpoch = 0;
  function interrupt() { active?.abort(); return task?.catch(() => {}); }
  function touch() { lastInteraction = now(); interrupt(); }
  // Only a submitted human chat counts as a reply, never ordinary desktop activity.
  function userMessage() { replyEpoch++; unanswered = 0; lastCheck = null; lastTopic = ''; touch(); }
  function pause(minutes = 30) { pausedUntil = now() + minutes * 60000; touch(); }
  function resume() { pausedUntil = 0; lastCheck = null; touch(); }
  function gate(snapshot) {
    const s = settings();
    if (!s.agentEnabled) return '本机助手已关闭';
    if (!s.awarenessEnabled) return '环境感知未开启';
    if (now() < pausedUntil) return '感知和主动问话已暂停';
    if (!s.proactiveEnabled) return '正在观察，主动问话未开启';
    if (unanswered >= unansweredLimit) return '已安静等待；发送聊天消息后恢复主动问话';
    const reason = blocked(); if (reason) return typeof reason === 'string' ? reason : '正在处理其他任务';
    if (!snapshot || now() - snapshot.at > Math.max(10000, (s.awarenessPollSeconds ?? 1) * 2000 + 2000)) return '等待可用窗口线索；隐私窗口会跳过';
    if (snapshot.idleSeconds >= 300) return '您已离开，暂不打扰';
    if (s.proactiveQuietFullscreen && snapshot.fullscreen) return '全屏勿扰中';
    if (/^(?:plana(?:alive)?|electron)(?:[ .-]|$)/i.test(snapshot.app)) return '角色自身窗口中，暂不主动问话';
    return '';
  }
  function waitSeconds(snapshot) {
    const s = settings(), time = now(), key = snapshot.app + '\n' + snapshot.title;
    const sceneChanged = key !== lastEvaluatedKey;
    const assessmentGap = (sceneChanged ? Math.min(15, s.proactiveInterval) : s.proactiveInterval) * 1000;
    return Math.max(0, Math.ceil(Math.max(
      6000 - (time - stableSince),
      lastCheck === null ? 0 : assessmentGap - (time - lastCheck),
      20000 - (time - lastInteraction),
      key === lastTopic ? (s.proactiveCooldown ?? 180) * 1000 - (time - lastSpoken) : 0
    ) / 1000));
  }
  function inspect() {
    const snapshot = observation(), reason = gate(snapshot);
    const nextCheckSeconds = reason || task ? null : waitSeconds(snapshot);
    return { reason: reason || (task ? '正在结合环境思考' : nextCheckSeconds ? `正在观察，约 ${nextCheckSeconds} 秒后判断是否开口` : '正在观察，即将判断是否开口'),
      nextCheckSeconds, lastCheck, lastOutcome, checks, spoken, unanswered, unansweredLimit, waitingForReply: unanswered >= unansweredLimit, lastObservationAt: snapshot?.at ?? null, pausedUntil };
  }
  async function tick() {
    const snapshot = observation(), time = now();
    if (gate(snapshot)) { if (active) interrupt(); stableKey = ''; return; }
    const key = snapshot.app + '\n' + snapshot.title;
    if (key !== stableKey) { stableKey = key; stableSince = time; if (active) interrupt(); return; }
    if (task || waitSeconds(snapshot) > 0) return;
    lastCheck = time; lastEvaluatedKey = key; checks++;
    const controller = new AbortController(), epoch = replyEpoch; active = controller;
    const prompt = { text: '根据当前已授权的有限桌面线索和近期对话，看看是否有具体的关心、好奇或能帮上的地方。可以自然地接上先前话题或提出一句简短想法，不必每次等老师求助；没有新内容，或刚问过还没得到回答，就保持安静。', character: 'plana', history: history().slice(-20) };
    task = Promise.resolve().then(async () => {
      try {
        const answer = await generate(prompt, controller.signal, { proactive: true, observation: snapshot });
        controller.signal.throwIfAborted();
        const latest = observation();
        if (gate(latest) || latest.app + '\n' + latest.title !== key) { lastOutcome = '场景已变化，已丢弃过期问话'; return; }
        if (answer.quiet !== false) { lastOutcome = '已判断：这一轮保持安静'; return; }
        const { quiet, ...reply } = answer;
        if (await deliver(reply)) {
          spoken++;
          // A delayed renderer acknowledgement must not undo a newer human reply.
          if (epoch !== replyEpoch) return;
          lastTopic = key; lastSpoken = now(); lastInteraction = now(); unanswered++;
          lastOutcome = unanswered >= unansweredLimit ? '连续主动开口两次未获回应，已安静等待' : '已主动开口，等待回应';
        }
        else lastOutcome = '您正在输入或忙碌，已让出对话';
      } catch (error) { if (!controller.signal.aborted) { lastOutcome = '主动判断请求失败，稍后重试'; onError(error); } else lastOutcome = '已取消过期判断'; }
      finally { if (active === controller) { active = null; task = null; } }
    });
    await task;
  }
  return { tick, inspect, interrupt, touch, userMessage, pause, resume, get pausedUntil() { return pausedUntil; }, get busy() { return Boolean(task); } };
}
if (typeof module !== "undefined" && module.exports) module.exports = { createProactiveController };
else globalThis.PlanaInitiative = { createProactiveController };
