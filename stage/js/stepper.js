// stage/js/stepper.js
// Space on the capture view: performs the next step of the demo run on the simulation, so the laptop shows what
// the wearer sees when the glasses are not linked. A press while the simulation is still reading a label waits for
// the read and then runs; at most one press waits.

const STEP_TEXT = {
  say: (s) => `say "${s.say}"`,
  tube: (s) => `pick up ${s.tube.slice(1)}, say "check"`,
  gesture: (s) => s.gesture,
  qr: () => 'record QR card',
};

export function stepText(step) {
  const kind = Object.keys(STEP_TEXT).find((k) => step && k in step);
  return kind ? STEP_TEXT[kind](step) : '?';
}

/** Sends one run step to a source the way the wearer does it; the record QR step belongs to the page. */
export function sendStep(source, step) {
  const says = (text) => (source.wearerSays ? source.wearerSays(text) : source.command({ type: 'say', text }));
  if (step.say) says(step.say);
  else if (step.tube) {
    source.command({ type: 'mockNext', tag: step.tube });
    says('check');
  } else if (step.gesture) source.command({ type: step.gesture });
}

export function createStepper({ steps, perform, isBusy, log = () => {} }) {
  let next = 0;
  let waiting = false;

  function run() {
    const step = steps[next];
    next += 1;
    log('step', `${next}/${steps.length}: ${stepText(step)}`);
    perform(step);
  }

  return {
    get position() {
      return next;
    },
    get finished() {
      return next >= steps.length;
    },
    get waiting() {
      return waiting;
    },
    press(snap) {
      if (next >= steps.length) {
        log('step', 'run finished: R starts it again');
        return;
      }
      if (isBusy(snap)) {
        log('step', waiting ? 'a step is already waiting for the read' : `step ${next + 1} waits for the read`);
        waiting = true;
        return;
      }
      run();
    },
    onSnapshot(snap) {
      if (!waiting || isBusy(snap)) return;
      waiting = false;
      if (next < steps.length) run();
    },
    reset() {
      if (next || waiting) log('step', 'back to step 1');
      next = 0;
      waiting = false;
    },
  };
}
