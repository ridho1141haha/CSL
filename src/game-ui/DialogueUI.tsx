import { useEffect, useMemo, useRef, useState } from 'react';
import { useDialogue } from '../stores/dialogueStore';
import { useGame } from '../stores/gameStore';
import { useSettings } from '../stores/settingsStore';
import { useStory } from '../stores/storyStore';
import { useSocial } from '../stores/socialStore';
import { useQuests } from '../stores/questStore';
import { useStats } from '../stores/statsStore';
import { usePlayer } from '../stores/playerStore';
import { getDialogue } from '../data/dialogue';
import { NPC_BY_ID } from '../data/npcs';
import { ZONE_BY_ID } from '../data/world';
import { evalCondition, type ConditionContext } from '../game/systems/conditions';
import { NODE_FX, CAM_BY_NODE } from '../data/chapters';
import { resolveCinematicProfile } from '../game/camera/cinematic';
import { requestShake } from '../game/runtime';
import { audio } from '../game/audio';
import { input } from '../game/input';

const PORTRAIT_COLORS: Record<string, string> = {
  ren: '#38bdf8',
  narrator: '#64748b',
  bully: '#78716c',
  gang: '#b45309',
  generic: '#94a3b8',
};

export function DialogueUI({ cinematic }: { cinematic: boolean }) {
  const nodeId = useDialogue((s) => s.nodeId);
  const awaitingChoice = useDialogue((s) => s.awaitingChoice);
  const advance = useDialogue((s) => s.advance);
  const choose = useDialogue((s) => s.choose);
  const zone = useGame((s) => s.currentZone);
  // ⚡ Bolt optimization: Math.round() prevents 60fps re-renders during fractional regen
  const hp = usePlayer((s) => Math.round(s.hp));
  const maxHp = usePlayer((s) => s.maxHp);
  const node = nodeId ? getDialogue(nodeId) : undefined;
  const [shown, setShown] = useState(0);
  const cps = useSettings((s) => s.typewriterCps);
  const subtitleScale = useSettings((s) => s.subtitleScale); // v0.10.0
  const reducedMotion = useSettings((s) => s.reducedMotion);
  const typing = useRef<number | null>(null);

  const text = node?.text ?? '';
  useEffect(() => {
    setShown(0);
    if (!text) return;
    let raf = 0;
    let lastN = -1;
    const start = performance.now();
    const step = () => {
      const n = Math.floor(((performance.now() - start) / 1000) * cps);
      if (n !== lastN) {
        lastN = n;
        setShown(Math.min(text.length, n));
        if (n % 3 === 0 && n > 0 && n <= text.length) audio.blip();
      }
      if (n < text.length) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [text, cps]);

  // BUG-FIX: NODE_FX — fire fade/shake transitions when entering specific nodes.
  // Previously NODE_FX data in chapters.ts was dead (nothing read it). Now we
  // trigger camera shake + fade overlay when the dialogue node matches.
  useEffect(() => {
    if (!nodeId) return;
    const fx = NODE_FX[nodeId];
    if (!fx) return;
    const game = useGame.getState();
    let timer: number | undefined;
    if (fx.fx === 'shake') {
      requestShake(0.5);
    } else if (fx.fx === 'fade-out') {
      game.setFade('out');
      timer = window.setTimeout(() => game.setFade('none'), 600);
    } else if (fx.fx === 'fade-in') {
      game.setFade('in');
      timer = window.setTimeout(() => game.setFade('none'), 600);
    }
    return () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
        // review-fix: node fade dilewati < 600 ms → timer reset batal dan layar
        // tertahan hitam. Reset di sini, kecuali transisi scene (requestScene)
        // sedang memegang fade-nya sendiri.
        const g = useGame.getState();
        if (!g.sceneLoading && g.fade !== 'none') g.setFade('none');
      }
    };
    // 'fp-to-tp' is handled by CameraRig via opening_complete flag, skip here
  }, [nodeId]);

  // choice visibility conditions evaluated against live state
  const visibleChoices = useMemo(() => {
    if (!node?.choices) return [];
    const story = useStory.getState();
    const ctx: ConditionContext = {
      flags: story.flags,
      chapter: story.chapter,
      route: story.route,
      beat: story.beat,
      quests: useQuests.getState().quests,
      relationships: useSocial.getState().relationships,
      stats: useStats.getState(),
      focus: usePlayer.getState().focus,
    };
    return node.choices.filter((c) => evalCondition(c.condition, ctx));
  }, [node, awaitingChoice]);

  const stateRef = useRef({ shown, textLength: text.length, awaitingChoice, advance, visibleChoices, choose });
  useEffect(() => {
    stateRef.current = { shown, textLength: text.length, awaitingChoice, advance, visibleChoices, choose };
  }, [shown, text.length, awaitingChoice, advance, visibleChoices, choose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const state = stateRef.current;
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        // review-fix: Space juga = 'jump' di input global (listener-nya jalan
        // lebih dulu). Tanpa ini, Spasi yang menutup dialog langsung membuat
        // Ren melompat di frame GAMEPLAY berikutnya.
        input.pressed.delete('jump');
        if (state.shown < state.textLength) setShown(state.textLength);
        else if (!state.awaitingChoice) state.advance();
      }
      // review-fix: dulu hanya /^Digit[12]$/ — pilihan ke-3 dst. (mis. Pak Budi
      // punya 4) tidak bisa dipilih via keyboard padahal hint bilang 1-N.
      const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
      if (state.awaitingChoice && m) {
        const c = state.visibleChoices[Number(m[1]) - 1];
        if (c) { audio.click(); state.choose(c); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!node) return null;
  const speaker = node.speaker;
  const portraitKey = node.portrait ?? 'generic';
  const color = PORTRAIT_COLORS[portraitKey] ?? NPC_BY_ID[portraitKey]?.color ?? '#94a3b8';
  const role = NPC_BY_ID[portraitKey]?.role ?? (speaker === 'NARATOR' ? 'NARASI' : 'SMA YUSON');
  const initial = speaker === 'NARATOR' ? '◆' : speaker[0];
  const cinProfile = resolveCinematicProfile({
    nodeId,
    emotion: node.emotion,
    speaker: node.speaker,
    poseKey: nodeId ? CAM_BY_NODE[nodeId] : null,
    hasShakeFx: nodeId ? NODE_FX[nodeId]?.fx === 'shake' : false,
  });

  return (
    <div
      className={`cinematic ${cinematic ? 'is-cinematic' : ''} mood-${cinProfile.mood}${reducedMotion ? ' reduced-motion' : ''}`}
      onClick={() => (shown < text.length ? setShown(text.length) : !awaitingChoice && advance())}
    >
      <div className="cinematic-vignette" aria-hidden="true" />
      {!reducedMotion && <div className="cinematic-grain" aria-hidden="true" />}
      {!cinematic && <div className="camera-tag">REN</div>}
      {!cinematic && (
        <div className="dlg-vitals">
          <div className="vitals-head"><b>REN</b><span>KELAS 12-B</span></div>
          <div className="meter">
            <div><span>HP</span><b>{Math.round(hp)} / {maxHp}</b></div>
            <i><b className="red" style={{ width: `${(hp / maxHp) * 100}%` }} /></i>
          </div>
        </div>
      )}
      {zone && <div className="dlg-loc">{ZONE_BY_ID[zone]?.label ?? ''}</div>}
      <div className="dialogue-box brackets">
        <div className="dlg-head">
          <span className="portrait" style={{ background: color }}>{initial}</span>
          <span className="speaker">{speaker}</span>
          <span className="chip dlg-tag">{role.toUpperCase()}</span>
        </div>
        <p className="dlg-text" style={{ fontSize: `${subtitleScale}em` }}>{text.slice(0, shown)}{shown < text.length ? '▌' : ''}</p>
        {!awaitingChoice ? (
          shown >= text.length && <button className="dlg-next">LANJUT ▸</button>
        ) : (
          <div className="choices">
            {visibleChoices.map((c, i) => (
              <button key={c.id} onClick={(e) => { e.stopPropagation(); audio.click(); choose(c); }}>
                <kbd>[{i + 1}]</kbd> {c.text.replace(/^\[[AB]\]\s*/, '')}
              </button>
            ))}
          </div>
        )}
        <div className="dlg-hints">
          <span><kbd>SPASI</kbd> LANJUT</span>
          {awaitingChoice && <span><kbd>1-{visibleChoices.length}</kbd> PILIH JAWABAN</span>}
        </div>
      </div>
      {cinematic && <div className="skip-hint">KLIK / SPASI UNTUK LANJUT</div>}
    </div>
  );
}
