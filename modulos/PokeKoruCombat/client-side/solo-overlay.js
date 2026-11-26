const arena = document.getElementById('PokeKoruCombat');
const message = arena.querySelector('.battle-message');
const messagePanel = arena.querySelector('.message-panel');
const battlePanel = arena.querySelector('.battle-panel');
const rewardAmount = arena.querySelector('.experience-amount');
const levelBadge = arena.querySelector('.level-badge');
const commandList = arena.querySelector('.moves');
const fighterElements = Array.from(arena.querySelectorAll('.fighter'), fighter => ({
    avatar: fighter.querySelector('.avatar'),
    sprite: fighter.querySelector('.fighter-sprite'),
    effect: fighter.querySelector('.fighter-effect'),
    name: fighter.querySelector('.fighter-name'),
    level: fighter.querySelector('.fighter-level'),
    healthMeter: fighter.querySelector('.health'),
    health: fighter.querySelector('.health-fill'),
    healthTrail: fighter.querySelector('.health-trail'),
    experience: fighter.querySelector('.experience-fill')
}));

let typingTimer;
let overlayAudio;

function enableOverlayAudio() {
    if (!window.AudioContext) return;
    overlayAudio ??= new AudioContext();
    if (overlayAudio.state === 'suspended') overlayAudio.resume().catch(() => {});
}

addEventListener('pointerdown', enableOverlayAudio);
addEventListener('keydown', enableOverlayAudio);

function playTone({ wave = 'triangle', from, to, seconds, volume, delay = 0 }) {
    if (overlayAudio?.state !== 'running') return;
    const start = overlayAudio.currentTime + delay;
    const tone = overlayAudio.createOscillator();
    const envelope = overlayAudio.createGain();
    tone.type = wave;
    tone.frequency.setValueAtTime(from, start);
    tone.frequency.exponentialRampToValueAtTime(to, start + seconds);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(volume, start + 0.008);
    envelope.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    tone.connect(envelope).connect(overlayAudio.destination);
    tone.start(start);
    tone.stop(start + seconds + 0.005);
}

function highlightMessage(text, players, typewriter) {
    clearInterval(typingTimer);
    const names = players.map(player => player.id_player.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'))
        .sort((a, b) => b.length - a.length);
    const highlights = new RegExp(
        '\\b(?:Turno de|Empieza|Gana)\\b|\\b\\d+ (?:de daño|PS)\\b|(?<!\\w)@?(?:' +
        names.join('|') + ')(?!\\w)', 'gi'
    );
    const parts = [];
    function addPart(value, highlighted = false) {
        const node = highlighted ? document.createElement('strong') : document.createTextNode('');
        parts.push({ node, value });
    }
    let offset = 0;
    for (const match of text.matchAll(highlights)) {
        addPart(text.slice(offset, match.index));
        addPart(match[0], true);
        offset = match.index + match[0].length;
    }
    addPart(text.slice(offset));
    message.replaceChildren(...parts.map(part => part.node));

    function reveal(length) {
        for (const { node, value } of parts) {
            node.textContent = value.slice(0, Math.max(0, length));
            length -= value.length;
        }
    }
    if (!typewriter || !text.length) {
        reveal(text.length);
        return;
    }
    const step = Math.max(1, Math.ceil(text.length / 56));
    let length = 1;
    let ticks = 0;
    enableOverlayAudio();
    reveal(length);
    typingTimer = setInterval(() => {
        const next = text.slice(length, length + step);
        length += step;
        reveal(length);
        if (next.trim() && ticks++ % 2 === 0) playTone({ from: 480, to: 340, seconds: 0.04, volume: 0.024 });
        if (length >= text.length) clearInterval(typingTimer);
    }, 32);
}

function showCommands({ phase, moveOptions = [], action }) {
    const options = ['combat', 'selection', 'charging'].includes(phase) ? moveOptions : [];
    battlePanel.classList.toggle('with-options', options.length > 0);

    commandList.replaceChildren(...options.map(({ command, kind, description }) => {
        const item = document.createElement('div');
        item.className = 'move-option';
        if (action && action.kind === kind) item.classList.add('selected');

        const label = document.createElement('strong');
        label.textContent = command;
        item.append(label);
        const detail = document.createElement('span');
        detail.className = 'move-detail';
        detail.textContent = description;
        item.append(detail);
        return item;
    }));
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function floatEffect(fighter, text, style, delay) {
    const effect = fighter.effect;
    effect.getAnimations().forEach(animation => animation.cancel());
    effect.textContent = text;
    effect.className = 'fighter-effect ' + style;
    if (reducedMotion.matches) {
        effect.animate([{ opacity: 1 }, { opacity: 1 }], { duration: 950, delay });
        return;
    }
    effect.animate([
        { transform: 'translate(-50%, .2em) scale(.8)', opacity: 0 },
        { transform: 'translate(-50%, 0) scale(1.12)', opacity: 1, offset: 0.22 },
        { transform: 'translate(-50%, -.75em) scale(1)', opacity: 0 }
    ], { duration: 640, delay, easing: 'ease-out' });
}

const impacts = {
    punch: { contact: 105, reach: 80, windup: 8, push: 23, color: '#fff4cf', duration: 245,
        tones: [{ from: 250, to: 105, seconds: 0.065, volume: 0.095 }] },
    kick: { contact: 215, reach: 115, windup: 27, push: 43, color: '#ffd49a', duration: 410,
        tones: [{ from: 150, to: 50, seconds: 0.14, volume: 0.15 },
            { from: 340, to: 160, seconds: 0.08, volume: 0.045 }] },
    risky: { contact: 260, reach: 48, windup: 20, push: 10, color: '#e7e0d4', duration: 450,
        tones: [{ wave: 'sine', from: 360, to: 195, seconds: 0.09, volume: 0.075 }] },
    heavy: { contact: 260, reach: 135, windup: 32, push: 63, color: '#ffbd70', duration: 570,
        tones: [{ wave: 'sine', from: 135, to: 35, seconds: 0.28, volume: 0.21 },
            { from: 440, to: 120, seconds: 0.09, volume: 0.06 }] },
    block: { contact: 260, reach: 98, windup: 20, push: 9, color: '#9beeff', duration: 450,
        tones: [{ from: 620, to: 290, seconds: 0.14, volume: 0.12 }] },
    magic: { contact: 290, push: 15, color: '#b78cff',
        tones: [{ wave: 'sine', from: 530, to: 760, seconds: 0.12, volume: 0.075 },
            { wave: 'sine', from: 800, to: 570, seconds: 0.17, volume: 0.055, delay: 0.055 }] }
};

function castSpark(attacker, defender) {
    const spark = document.createElement('span');
    spark.className = 'magic-spark';
    spark.setAttribute('aria-hidden', 'true');
    arena.append(spark);
    const bounds = arena.getBoundingClientRect();
    const point = ({ avatar }) => {
        const box = avatar.getBoundingClientRect();
        return [box.left - bounds.left + box.width / 2, box.top - bounds.top + box.height / 2];
    };
    const [x1, y1] = point(attacker);
    const [x2, y2] = point(defender);
    const flight = spark.animate([
        { left: x1 + 'px', top: y1 + 'px', transform: 'translate(-50%, -50%) scale(.4)', opacity: 0 },
        { left: x1 + 'px', top: y1 + 'px', transform: 'translate(-50%, -50%)', opacity: 1, offset: 0.2 },
        { left: x2 + 'px', top: y2 + 'px', transform: 'translate(-50%, -50%) scale(.7)', opacity: 1 }
    ], { duration: impacts.magic.contact, easing: 'ease-in', fill: 'forwards' });
    flight.finished.then(() => spark.remove(), () => spark.remove());
}

function impactRing(defender, color, delay) {
    const ring = document.createElement('span');
    ring.className = 'impact-ring';
    ring.style.setProperty('--impact-color', color);
    defender.avatar.append(ring);
    const animation = ring.animate([
        { transform: 'translate(-50%, -50%) scale(.45)', opacity: 1 },
        { transform: 'translate(-50%, -50%) scale(2.4)', opacity: 0 }
    ], { duration: 420, delay, easing: 'ease-out' });
    animation.finished.then(() => ring.remove(), () => ring.remove());
}

function showDamageMarkers({ target, kind, damage, healed, heavy, blocked }, contact) {
    const style = heavy ? 'heavy' : blocked ? 'block' : kind === 'magic' || !damage ? 'magic' : '';
    floatEffect(fighterElements[target], damage ? '−' + damage : '0 de daño', style, contact);
    if (healed) floatEffect(fighterElements[1 - target], '+' + healed + ' PS', 'heal', contact);
}

function animateAttack({ target, kind, damage, heavy, blocked }, profile) {
    const attacker = fighterElements[1 - target];
    const defender = fighterElements[target];
    const origin = attacker.avatar.getBoundingClientRect();
    const destination = defender.avatar.getBoundingClientRect();
    const dx = destination.left + destination.width / 2 - origin.left - origin.width / 2;
    const dy = destination.top + destination.height / 2 - origin.top - origin.height / 2;
    const distance = Math.hypot(dx, dy) || 1;
    const motionScale = Math.min(origin.width, destination.width, origin.height, destination.height) / 270;
    const shift = (amount, scale = 1) =>
        `translate(${dx / distance * amount * motionScale}px, ${dy / distance * amount * motionScale}px) scale(${scale})`;
    const { contact, reach, windup, push, color, duration } = profile;

    if (kind === 'magic') {
        castSpark(attacker, defender);
        attacker.avatar.animate([
            { filter: 'none' },
            { transform: 'translateY(-.09em) scale(1.09)', filter: 'drop-shadow(0 0 .14em #9c71ef)' },
            { filter: 'none' }
        ], { duration: 420, easing: 'ease-in-out' });
    } else {
        const hit = shift(reach, heavy ? 1.13 : 1.07);
        const hitFrame = contact / duration;
        attacker.avatar.animate([
            { transform: 'translate(0, 0)' },
            { transform: shift(-windup), offset: hitFrame * 0.66 },
            { transform: hit, offset: hitFrame },
            { transform: hit, offset: hitFrame + (heavy ? 0.2 : 0.02) },
            { transform: 'translate(0, 0)' }
        ], { duration });
    }
    if (damage > 0) {
        if (heavy || blocked) impactRing(defender, blocked ? '#9beeff' : '#ffbd70', contact);
        if (heavy) {
            arena.animate([
                { translate: '0 0' }, { translate: '9px -4px' }, { translate: '-7px 3px' },
                { translate: '4px -1px' }, { translate: '0 0' }
            ], { delay: contact, duration: 220, easing: 'ease-out' });
        }
        defender.avatar.animate([
            { transform: 'translateX(0)', filter: 'none' },
            { transform: shift(push),
                filter: `brightness(${heavy ? 1.9 : 1.45}) drop-shadow(0 0 .1em ${color})`, offset: 0.3 },
            { transform: shift(-push / 6), offset: 0.62 },
            { transform: 'translateX(0)', filter: 'none' }
        ], { duration: heavy ? 380 : 290, delay: contact, easing: 'ease-out' });
    }
}

let experienceFrame;
let impactTimer;

function paintHealth(fighter, player, tookDamage = false) {
    const { health, healthTrail, healthMeter } = fighter;
    const hp = Math.max(0, player.ps / player.psBase);
    const width = `${hp * 100}%`;
    healthTrail.classList.toggle('trailing', tookDamage);
    healthTrail.style.width = width;
    health.style.width = width;
    health.style.backgroundColor = hp < 0.1 ? '#d31414' : hp < 0.5 ? '#d39614' : '';
    healthMeter.setAttribute('aria-valuenow', player.ps);
}

function showExperience(reward) {
    cancelAnimationFrame(experienceFrame);
    messagePanel.classList.toggle('with-experience', Boolean(reward));
    levelBadge.textContent = '';
    if (!reward) return;
    const { fighter, awarded, oldLevel, oldProgress, newLevel, newProgress } = reward;
    const { level, experience, sprite } = fighterElements[fighter];
    const leveledUp = newLevel > oldLevel;
    rewardAmount.textContent = '+' + awarded + ' XP';

    function paint(currentLevel, progress) {
        level.textContent = 'Nv' + currentLevel;
        experience.style.width = `${100 * progress}%`;
    }

    function celebrate() {
        levelBadge.textContent = '¡Nivel ' + newLevel + '!';
        if (!reducedMotion.matches) {
            sprite.animate([
                { scale: 1, filter: 'none' },
                { scale: 1.2, filter: 'drop-shadow(0 0 30px #ffd860)' },
                { scale: 1, filter: 'none' }
            ], { duration: 650, easing: 'ease-out' });
        }
    }

    if (reducedMotion.matches) {
        paint(newLevel, newProgress);
        if (leveledUp) celebrate();
        return;
    }

    paint(oldLevel, oldProgress);
    const distance = newLevel - oldLevel + newProgress - oldProgress;
    const firstLevelAt = leveledUp ? 2250 * (1 - oldProgress) / distance : Infinity;
    const started = performance.now();
    function fill(now) {
        const elapsed = now - started;
        if (elapsed >= firstLevelAt && elapsed < firstLevelAt + 180) {
            paint(oldLevel, 1);
            if (!levelBadge.textContent) celebrate();
            experienceFrame = requestAnimationFrame(fill);
            return;
        }
        const time = Math.min(1, (elapsed - (elapsed >= firstLevelAt + 180 ? 180 : 0)) / 2250);
        if (time === 1) {
            paint(newLevel, newProgress);
        } else {
            const progress = oldProgress + distance * time;
            const levels = Math.min(newLevel - oldLevel, Math.floor(progress));
            paint(oldLevel + levels, Math.min(1, progress - levels));
        }
        if (leveledUp && !levelBadge.textContent && (time === 1 || oldProgress + distance * time >= 1)) celebrate();
        if (time < 1) experienceFrame = requestAnimationFrame(fill);
    }
    experienceFrame = requestAnimationFrame(fill);
}

const events = new EventSource('/events');
events.onmessage = ({ data }) => {
    clearTimeout(impactTimer);
    const state = JSON.parse(data);
    arena.hidden = !state;
    arena.dataset.phase = state?.phase || '';
    if (!state) {
        clearInterval(typingTimer);
        showExperience();
        return;
    }

    highlightMessage(state.message, state.players, !['combat', 'selection', 'charging'].includes(state.phase));
    showCommands(state);
    fighterElements[1].sprite.textContent = state.bot ? '🤖' : '👤';
    state.players.forEach((player, index) => {
        const fighter = fighterElements[index];
        const { avatar, sprite, name, level, experience } = fighter;
        avatar.classList.toggle('draw-winner', state.phase === 'draw' && state.turn === index);
        const attacker = state.phase === 'action' ? 1 - state.action.target : state.phase === 'charging' ? 1 : state.turn;
        sprite.classList.toggle('active-fighter', attacker === index);
        name.textContent = player.id_player;
        name.title = player.id_player;
        level.textContent = 'Nv' + player.level;
        if (state.phase !== 'action') paintHealth(fighter, player);
        experience.style.width = `${100 * Math.min(1, player.exp / player.expNivel)}%`;
    });
    showExperience(state.experience);
    if (state.phase === 'action') {
        const action = state.action;
        const profile = impacts[action.blocked ? 'block' : action.heavy && action.kind !== 'magic' ? 'heavy' : action.kind];
        if (!reducedMotion.matches) animateAttack(action, profile);
        showDamageMarkers(action, profile.contact);
        const tones = action.heavy && action.kind === 'magic' ? [...profile.tones, impacts.heavy.tones[0]] : profile.tones;
        for (const tone of tones) {
            playTone({ ...tone, delay: (tone.delay || 0) + profile.contact / 1000 });
        }
        if (action.healed) playTone({ wave: 'sine', from: 440, to: 660, seconds: 0.18,
            volume: 0.05, delay: profile.contact / 1000 + 0.17 });
        impactTimer = setTimeout(() => {
            state.players.forEach((player, index) => paintHealth(fighterElements[index], player,
                index === action.target && action.damage > 0 && !reducedMotion.matches));
        }, profile.contact + (action.heavy && !reducedMotion.matches ? 110 : 0));
    }
};
events.onerror = () => { arena.hidden = true; };
