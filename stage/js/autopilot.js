// stage/js/autopilot.js
// Plays the demo script beat by beat against the current source, with a caption per beat. Stopping or
// restarting cancels the running pass; every wait checks it is still the live pass. Before each action
// it waits (bounded) until the glasses finish reading the last tube, so a slow read never gets a
// confirm meant for it too early. Both stage switches are sent back at start and stop whatever the stage
// believes; the glasses ignore a setting that does not change.

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RESET_SETTLE_MS = 900;
const SETTLE_STEP_MS = 100;
export const SETTLE_MAX_MS = 10000;

const isAction = (beat) => Boolean(beat.say || beat.nod || beat.tap || beat.toggle);
export const working = (snap) => Boolean(snap && (snap.busy || snap.state?.target?.labelCheck === 'pending'));

export function createAutopilot({ beats, getSource, getSnapshot = () => null, onBeat, onEnd, log = () => {}, sleep = defaultSleep }) {
  let pass = 0;
  let touched = null;

  function switchesBack(source) {
    source.setLoudRoom?.(false);
    source.setAiOffline?.(false);
  }

  function restoreSwitches() {
    if (!touched) return;
    const source = touched;
    touched = null;
    switchesBack(source);
  }

  async function settle(myPass, beat) {
    let waited = 0;
    while (working(getSnapshot()) && waited < SETTLE_MAX_MS) {
      if (pass !== myPass) return;
      await sleep(SETTLE_STEP_MS);
      waited += SETTLE_STEP_MS;
    }
    if (waited >= SETTLE_MAX_MS) log('autopilot', `beat ${beat.id}: glasses still busy after ${SETTLE_MAX_MS} ms, going on`);
    else if (waited > 0) log('autopilot', `beat ${beat.id}: waited ${waited} ms for the glasses`);
  }

  function act(source, beat) {
    if (beat.toggle === 'loudRoom') source.setLoudRoom(beat.on);
    else if (beat.toggle === 'aiOffline') source.setAiOffline(beat.on);
    if (beat.tube) source.command({ type: 'mockNext', tag: beat.tube });
    if (beat.say) source.wearerSays(beat.say);
    else if (beat.nod) source.command({ type: 'nod' });
    else if (beat.tap) source.command({ type: 'tap' });
  }

  async function run(myPass) {
    const source = getSource();
    log('autopilot', `start (${beats.length} beats, source ${source.kind})`);
    touched = source;
    switchesBack(source);
    source.command({ type: 'reset' });
    await sleep(RESET_SETTLE_MS);
    for (const beat of beats) {
      if (pass !== myPass) return;
      if (isAction(beat)) await settle(myPass, beat);
      if (pass !== myPass) return;
      onBeat(beat);
      log('autopilot', `beat ${beat.id}: ${beat.kind ?? ''}${beat.say ?? ''}${beat.nod ? 'nod' : ''}${beat.tap ? 'tap' : ''}${beat.toggle ? `${beat.toggle} ${beat.on ? 'on' : 'off'}` : ''}${beat.tube ? ` (${beat.tube})` : ''}`);
      act(source, beat);
      await sleep(beat.holdMs);
    }
    if (pass !== myPass) return;
    pass += 1;
    touched = null;
    log('autopilot', 'done');
    onEnd();
  }

  return {
    get running() {
      return pass % 2 === 1;
    },
    start() {
      if (pass % 2 === 1) pass += 1;
      pass += 1;
      run(pass).catch((err) => log('autopilot', `failed: ${err.message}`));
    },
    stop() {
      if (pass % 2 === 1) {
        pass += 1;
        restoreSwitches();
        log('autopilot', 'stopped');
        onEnd();
      }
    },
  };
}
