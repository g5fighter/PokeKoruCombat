const fs = require('node:fs');
const path = require('node:path');
const Battle = require('./batalla');
const Player = require('./player');

const moves = new Map([
    ['!puños', { name: 'Puños', kind: 'punch', power: [17, 20, 23], description: 'Golpe fiable' }],
    ['!patada', { name: 'Patada', kind: 'kick', power: [8, 25, 32], description: 'Más fuerte, menos constante' }],
    ['!arriesgado', { name: 'Ataque arriesgado', kind: 'risky', power: [3, 39], description: 'Golpe débil o devastador' }],
    ['!magia', { name: 'Magia', kind: 'magic', power: [0, 15, 24], heal: [0, 0, 18], description: 'Puede fallar o curarte' }]
]);
const pick = options => options[Math.floor(Math.random() * options.length)];
const moveHint = '!puños, !patada, !arriesgado o !magia';
const aliases = new Map([
    ['!ataque', '!puños'], ['!attack', '!puños'], ['!ataque1', '!puños'],
    ['!punos', '!puños'], ['!ataque2', '!patada'], ['!ataque3', '!arriesgado']
]);
const selectionDuration = 300;
const chargeDuration = 8000;
const chargeMove = { name: 'Golpe cargado', kind: 'risky', power: [39] };
const blockOption = { command: '!bloqueo', kind: 'block', description: 'Reduce el daño y prepara un contraataque' };
const counterDamage = 15;
const introDuration = 2000;
const drawAnimationDuration = 1800;
const drawDuration = 1600;
const moveOptions = Array.from(moves, ([command, { kind, description }]) => ({ command, kind, description }));
const record = ({ level, exp, winned, losed }) => ({ level, exp, winned, losed });

module.exports = function createGame({ dataFile, publish, say, settle, demo = false }) {
    const players = Object.create(null);
    if (fs.existsSync(dataFile)) Object.assign(players, JSON.parse(fs.readFileSync(dataFile, 'utf8')));
    const handled = new Set();
    let active;

    function announce(message) {
        Promise.resolve().then(() => say(message)).catch(error => console.error(error.message));
    }

    function resolveRedemption(redemption, status) {
        Promise.resolve().then(() => settle(redemption, status)).catch(error => {
            console.error('Redemption %s (%s): %s. Check the Twitch reward queue.', redemption.id, status, error.message);
        });
    }

    function update(match, message, action, experience) {
        publish({
            players: [match.battle.player1, match.battle.player2],
            bot: match.bot,
            phase: match.phase,
            turn: ['draw', 'combat', 'selection'].includes(match.phase) ? match.battle.turno % 2 : null,
            moveOptions: match.phase === 'charging' ? [blockOption] : moveOptions,
            message,
            action,
            experience
        });
    }

    function finish(match, message, status, experience) {
        clearTimeout(match.timer);
        match.phase = 'finished';
        update(match, message, undefined, experience);
        announce(experience ? message + ' +' + experience.awarded + ' XP.' +
            (experience.newLevel > experience.oldLevel ? ' ¡Nivel ' + experience.newLevel + '!' : '') : message);
        resolveRedemption(match.redemption, status);
        setTimeout(() => {
            active = undefined;
            publish(null);
        }, experience ? 5200 : 3000).unref();
    }

    function waitForTurn(match) {
        clearTimeout(match.timer);
        match.timer = setTimeout(() => {
            finish(match, '@' + match.login + ', se acabó el tiempo. Se devolverán tus puntos.', 'CANCELED');
        }, 60000);
    }

    function saveFight(match) {
        const { player1, player2 } = match.battle;
        const next = Object.assign(Object.create(null), players);
        next[player1.id_player] = { ...record(player1), lastSoloRedemption: match.redemption.id };
        if (!match.bot) {
            next[player2.id_player] = { ...players[player2.id_player], ...record(player2) };
        }
        fs.mkdirSync(path.dirname(dataFile), { recursive: true });
        fs.writeFileSync(dataFile + '.tmp', JSON.stringify(next));
        fs.renameSync(dataFile + '.tmp', dataFile);
        Object.assign(players, next);
    }

    function finishFight(match, winner, loser) {
        let experience;
        if (winner.id_player !== 'Koru Bot') {
            winner.winned++;
            const oldLevel = winner.level;
            const oldProgress = Math.min(1, winner.exp / winner.expNivel);
            const awarded = winner.gainExperienece(loser, false);
            experience = {
                fighter: winner === match.battle.player1 ? 0 : 1,
                awarded,
                oldLevel,
                oldProgress,
                newLevel: winner.level,
                newProgress: Math.min(1, winner.exp / winner.expNivel)
            };
        }
        loser.losed++;
        try {
            saveFight(match);
        } catch (error) {
            console.error(error.message);
            finish(match, '@' + match.login + ', no se pudo guardar el resultado. Se devolverán tus puntos.', 'CANCELED');
            return;
        }
        finish(match, '¡Gana ' + winner.id_player + '!', 'FULFILLED', experience);
    }

    function botTurn(match) {
        clearTimeout(match.timer);
        match.timer = setTimeout(() => {
            const charge = (demo && !match.botHasActed) || Math.random() < 0.25;
            match.botHasActed = true;
            if (charge) {
                match.phase = 'charging';
                const message = '¡Koru Bot prepara un golpe cargado! @' + match.login + ', tienes 8 s para usar !bloqueo.';
                update(match, message);
                announce(message);
                match.timer = setTimeout(() => {
                    takeTurn(match, match.battle.player2, match.battle.player1, 0, chargeMove);
                }, chargeDuration);
                return;
            }
            takeTurn(match, match.battle.player2, match.battle.player1, 0, pick([...moves.values()]));
        }, 1200);
    }

    function takeTurn(match, attacker, defender, hit, move, blocked = false) {
        clearTimeout(match.timer);
        match.phase = 'selection';
        const message = blocked ? '¡Bloqueo a tiempo!' : attacker.id_player + ' usa ' + move.name + '.';
        update(match, message, { kind: move.kind });
        match.timer = setTimeout(() => resolveAttack(match, attacker, defender, hit, move, blocked), selectionDuration);
    }

    function resolveAttack(match, attacker, defender, hit, move, blocked) {
        const levelFactor = Math.sqrt((attacker.level + 12) / (defender.level + 12));
        const experienceBonus = 1 + 0.002 * (attacker.level - 1);
        const multiplier = Math.max(0.75, Math.min(1.35, levelFactor * experienceBonus));
        const power = pick(move.power);
        const counter = Boolean(match.counterReady && hit === 1 && power > 0);
        if (counter) match.counterReady = false;
        if (blocked) match.counterReady = true;
        const damage = Math.min(defender.ps, Math.round(power * multiplier * (blocked ? 0.25 : 1)) +
            (counter ? counterDamage : 0));
        const oldHp = attacker.ps;
        defender.damagePlayer(damage);
        if (move.heal) attacker.recoverPlayer(pick(move.heal));
        const healed = attacker.ps - oldHp;
        match.battle.changeTurno();

        const heavy = counter || (!blocked && move.kind === 'risky' && power === 39);
        const action = { target: hit, kind: move.kind, damage, healed, heavy, blocked, counter };
        const description = attacker.id_player + ' usó ' + move.name + '. ' +
            defender.id_player + ' recibió ' + damage + ' de daño.' +
            (healed ? ' ' + attacker.id_player + ' recuperó ' + healed + ' PS.' : '') +
            (blocked ? ' ¡Bloqueado! Tu próximo acierto inflige +15 de daño.' : '') +
            (counter ? ' ¡Contraataque!' : '');
        match.phase = 'action';
        update(match, description, action);
        announce(description);
        match.timer = setTimeout(() => {
            if (defender.ps <= 0) {
                finishFight(match, attacker, defender);
                return;
            }
            match.phase = 'combat';
            const turnMessage = 'Turno de ' + defender.id_player + '.' +
                (match.counterReady && hit === 0 ? ' ¡Contraataque listo!' : '');
            update(match, turnMessage);
            announce(turnMessage + ' PS: ' + attacker.id_player + ' ' + attacker.ps + ', ' + defender.id_player + ' ' + defender.ps + '.');
            if (match.bot && defender === match.battle.player2) botTurn(match);
            else waitForTurn(match);
        }, heavy || blocked ? 2400 : 1500);
    }

    function startFight(match) {
        const { player1, player2 } = match.battle;
        const playerOneStarts = Math.random() < 0.5;
        if (!playerOneStarts) match.battle.changeTurno();
        const starter = playerOneStarts ? player1 : player2;
        match.phase = 'draw';
        update(match, 'El sorteo decide: empieza ' + starter.id_player + '.');
        match.timer = setTimeout(() => {
            match.phase = 'combat';
            const message = 'Turno de ' + starter.id_player + '.';
            update(match, message);
            announce(message + ' Movimientos: ' + moveHint + '.');
            if (match.bot && !playerOneStarts) botTurn(match);
            else waitForTurn(match);
        }, drawDuration);
    }

    function showDraw(match) {
        match.phase = 'drawing';
        update(match, 'Sorteando el primer turno…');
        match.timer = setTimeout(() => startFight(match), drawAnimationDuration);
    }

    return {
        redeem(redemption) {
            if (handled.has(redemption.id)) return;
            handled.add(redemption.id);
            if (handled.size > 2000) handled.delete(handled.values().next().value);

            const login = redemption.user_login.toLowerCase();
            if (players[login]?.lastSoloRedemption === redemption.id) {
                resolveRedemption(redemption, 'FULFILLED');
                return;
            }
            if (active) {
                announce('@' + login + ', ya hay un combate. Se devolverán tus puntos.');
                resolveRedemption(redemption, 'CANCELED');
                return;
            }
            const opponent = redemption.mode === 'viewer'
                ? redemption.user_input?.trim().toLowerCase().match(/^@?([a-z0-9_]{1,25})$/)?.[1]
                : null;
            if (redemption.mode === 'viewer' && (!opponent || opponent === login)) {
                announce('@' + login + ', indica el nombre de otro usuario de Twitch. Se devolverán tus puntos.');
                resolveRedemption(redemption, 'CANCELED');
                return;
            }
            const viewer = new Player(login, players);
            const rival = opponent ? new Player(opponent, players) : new Player('Koru Bot', {
                'Koru Bot': { level: viewer.level, exp: 0, winned: 0, losed: 0 }
            });
            viewer.ps = viewer.psBase = 100;
            rival.ps = rival.psBase = 100;
            const battle = new Battle(login, [login, rival.id_player], null, { player1: viewer, player2: rival });
            const match = { login, battle, redemption, bot: !opponent, phase: 'opening' };
            active = match;
            const message = '@' + login + ' vs. ' + (opponent ? '@' : '') + rival.id_player + '. Se sortea el primer turno.';
            update(match, message);
            announce(message);
            match.timer = setTimeout(() => showDraw(match), introDuration);
        },

        command(userId, message, login) {
            const match = active;
            if (!match) return;
            const { player1, player2 } = match.battle;
            const command = message.trim().toLowerCase();
            if (match.phase === 'charging') {
                if (userId === match.redemption.user_id && command === blockOption.command) {
                    takeTurn(match, player2, player1, 0, chargeMove, true);
                }
                return;
            }
            if (match.phase !== 'combat') return;
            const fighter = userId === match.redemption.user_id ? player1 :
                !match.bot && login?.toLowerCase() === player2.id_player ? player2 : null;
            if (!fighter) return;

            const move = moves.get(aliases.get(command) || command);
            if (!move || !match.battle.isRonda(fighter.id_player)) return;
            const defender = fighter === player1 ? player2 : player1;
            takeTurn(match, fighter, defender, fighter === player1 ? 1 : 0, move);
        }
    };
};
