import assert from "node:assert/strict";
import { test } from "node:test";

// A stand-in for any Web Audio node: every method returns another node, so `a.connect(b).connect(c)`
// chains work and property writes are accepted.
function fakeNode() {
  const target = function () {};
  return new Proxy(target, {
    get(_, prop) {
      if (prop === "getChannelData") return () => new Float32Array(64);
      if (prop === "getFloatTimeDomainData") return () => {};
      if (prop === "stream") return { getAudioTracks: () => [] };
      if (prop === "then") return undefined;
      return fakeNode();
    },
    set: () => true,
    apply: () => fakeNode(),
  });
}

class FakeContext {
  constructor() {
    this.sampleRate = 8000;
    this.currentTime = 0;
    this.state = "suspended";
    this.destination = fakeNode();
    return new Proxy(this, {
      get: (self, prop) => {
        if (prop in self) return self[prop];
        if (prop === "createBuffer") return (_, length) => ({ duration: length / 8000, getChannelData: () => new Float32Array(length) });
        return () => (String(prop).startsWith("create") ? fakeNode() : undefined);
      },
    });
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  suspend() {
    this.state = "suspended";
    return Promise.resolve();
  }
  close() {
    this.state = "closed";
    return Promise.resolve();
  }
}

async function load(AudioContext) {
  globalThis.window = { AudioContext, setInterval: () => 0 };
  globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  return import(`./audio.js?case=${Math.random()}`);
}

test("without an AudioContext the audio degrades to silence", async () => {
  const { createAudio } = await load(undefined);
  const audio = createAudio();
  assert.equal(audio.available, false);
  assert.equal(audio.muted, true);
  assert.equal(audio.start(), false);
  audio.setPhase("burn");
  audio.setPhase("result");
  assert.equal(audio.stream, null);
  assert.equal(audio.debug.level(), 0);
  assert.equal(audio.debug.state, "none");
});

test("a context that cannot be built degrades to silence", async () => {
  const { createAudio } = await load(
    class {
      constructor() {
        throw new Error("blocked");
      }
    },
  );
  const audio = createAudio();
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(audio.start(), false);
  } finally {
    console.warn = warn;
  }
  assert.equal(audio.available, false);
});

test("the ignition fires on the burn and the bell when the result arrives", async () => {
  const { createAudio } = await load(FakeContext);
  const audio = createAudio();
  assert.equal(audio.available, true);
  assert.equal(audio.muted, false);
  assert.equal(audio.start(), true);
  assert.equal(audio.debug.state, "running");
  assert.equal(audio.debug.counts.ignite, 0);
  audio.setPhase("burn");
  assert.equal(audio.debug.counts.ignite, 1);
  assert.equal(audio.debug.counts.bell, 0);
  audio.setPhase("burn");
  assert.equal(audio.debug.counts.ignite, 1, "a repeated phase does not retrigger the cue");
  audio.setPhase("result");
  assert.equal(audio.debug.counts.bell, 1);
  assert.equal(audio.debug.counts.warm, 1);
  audio.setPhase("form");
  audio.setPhase("burn");
  assert.equal(audio.debug.counts.ignite, 2);
  audio.dispose();
});

test("muting toggles without needing a context to exist", async () => {
  const { createAudio } = await load(FakeContext);
  const audio = createAudio();
  audio.setMuted(true);
  assert.equal(audio.muted, true);
  audio.setMuted(false);
  assert.equal(audio.muted, false);
});

test("every theme profile plays the burn and result cues, and a profile switch does not retrigger them", async () => {
  const { createAudio, SOUND_THEMES } = await load(FakeContext);
  assert.deepEqual(SOUND_THEMES.sort(), ["courtyard", "gentle", "lacquer"]);
  for (const theme of SOUND_THEMES) {
    const audio = createAudio(theme);
    audio.start();
    audio.setPhase("burn");
    audio.setPhase("result");
    assert.equal(audio.debug.counts.bell, 1, theme);
    audio.setProfile("gentle");
    audio.setProfile("lacquer");
    assert.equal(audio.debug.counts.bell, 1, `${theme}: switching profile rings no bell`);
    audio.dispose();
  }
});

test("an unknown profile falls back to the courtyard sound", async () => {
  const { createAudio } = await load(FakeContext);
  const audio = createAudio("nope");
  audio.start();
  audio.setPhase("result");
  assert.equal(audio.debug.counts.bell, 1);
  audio.dispose();
});
