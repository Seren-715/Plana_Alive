// Idle events share the conversation player. A human always gets priority.
export function createCompanionController({ now = Date.now, random = Math.random, blocked, available, speak, status = () => {} }) {
  let enabled = false, interval = 600000, next = Infinity, busy = false, controller, epoch = 0, unanswered = 0, topicIndex = -1;
  const topics = ['点心', '整理什亭之匣', '窗边的片刻', '工作间隙'];
  function schedule() { next = now() + interval * (.85 + random() * .3); }
  function cancel() { epoch++; controller?.abort(); }
  return {
    configure(value) {
      const active = Boolean(value.duoEnabled && value.duoEvents), delay = value.duoInterval * 1000;
      if (enabled === active && interval === delay) return;
      enabled = active; interval = delay; cancel(); if (active) schedule(); else next = Infinity;
    },
    touch(reply = false) { cancel(); if (reply) unanswered = 0; if (enabled) schedule(); },
    inspect: () => ({ enabled, busy, unanswered, next }),
    async tick() {
      if (!enabled || busy || unanswered >= 2 || now() < next || blocked()) return;
      busy = true; const token = epoch, abort = new AbortController(); controller = abort;
      try {
        if (!await available() || token !== epoch || blocked()) return;
        // Avoid repeating the same topic on adjacent events.
        topicIndex = (topicIndex + 1 + Math.floor(random() * (topics.length - 1))) % topics.length;
        const first = random() < .5 ? 'plana' : 'arona'; let previous = '';
        for (const character of [first, first === 'plana' ? 'arona' : 'plana']) {
          abort.signal.throwIfAborted(); if (token !== epoch || !await available()) return;
          previous = await speak({ character, topic: topics[topicIndex], previous }, abort.signal);
          abort.signal.throwIfAborted(); if (!previous) return;
        }
        unanswered++; status(unanswered >= 2 ? '双人闲聊已安静等待，发送消息后恢复。' : '双人闲聊结束。');
      } catch (error) { if (!abort.signal.aborted) status('双人事件暂缓：' + error.message); }
      finally { if (controller === abort) controller = null; busy = false; if (enabled) schedule(); }
    }
  };
}
