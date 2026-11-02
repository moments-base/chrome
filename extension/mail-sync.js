// 작성창별 디바운스 + 직렬 저장. 실패 후에는 사용자의 재시도까지 멈춥니다.
globalThis.CRM_CREATE_SYNC = ({
  read,
  save,
  onStatus,
  onSaved,
  onError,
  delay = 700,
}) => {
  let dirty = false,
    paused = false,
    stopped = false,
    running = null,
    timer,
    last;
  async function drain() {
    while (dirty && !stopped && !paused) {
      dirty = false;
      try {
        const snapshot = read();
        if (JSON.stringify(snapshot) === last) {
          onSaved();
          continue;
        }
        onStatus("제목·본문 저장 중…");
        await save(snapshot);
        if (stopped) return;
        last = JSON.stringify(snapshot);
        onSaved();
      } catch (error) {
        if (stopped) return;
        paused = true;
        dirty = true;
        onError(error);
      }
    }
  }
  function run() {
    clearTimeout(timer);
    if (stopped || paused) return Promise.resolve();
    if (!running)
      running = drain().finally(() => {
        running = null;
      });
    return running;
  }
  return {
    change() {
      if (stopped) return;
      dirty = true;
      if (paused) return;
      onStatus("변경 내용 저장 대기 중…");
      clearTimeout(timer);
      timer = setTimeout(run, delay);
    },
    flush() {
      dirty = true;
      paused = false;
      return run();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
    get paused() {
      return paused;
    },
  };
};
