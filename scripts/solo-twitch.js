const { setTimeout: delay } = require('node:timers/promises');
const EVENTSUB_URL = 'wss://eventsub.wss.twitch.tv/ws';
const REDEMPTION_EVENT = 'channel.channel_points_custom_reward_redemption.add';
const CHAT_EVENT = 'channel.chat.message';

module.exports = async function connectTwitch({ token, rewardId, viewerRewardId, createCost, createViewerReward }) {
    if (!token) throw new Error('Set TWITCH_ACCESS_TOKEN to the broadcaster user access token.');
    const validate = () => fetch('https://id.twitch.tv/oauth2/validate', {
        headers: { Authorization: `OAuth ${token}` },
        signal: AbortSignal.timeout(8000)
    });
    const validation = await validate();
    if (!validation.ok) throw new Error('Twitch rejected TWITCH_ACCESS_TOKEN.');
    const identity = await validation.json();
    const scopes = createCost === undefined
        ? ['channel:manage:redemptions', 'user:read:chat', 'user:write:chat']
        : ['channel:manage:redemptions'];
    if (!identity.user_id || scopes.some(scope => !identity.scopes?.includes(scope))) {
        throw new Error(`Authorize the broadcaster account with: ${scopes.join(', ')}.`);
    }

    const broadcaster = identity.user_id;
    const headers = {
        Authorization: `Bearer ${token}`,
        'Client-Id': identity.client_id,
        'Content-Type': 'application/json'
    };
    async function helix(path, method = 'GET', body) {
        const response = await fetch(`https://api.twitch.tv/helix/${path}`, {
            method,
            headers,
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(8000)
        });
        const result = await response.json();
        if (!response.ok) {
            const error = new Error(`Twitch ${method} failed (${response.status}): ${result.message}`);
            error.status = response.status;
            throw error;
        }
        return result;
    }

    const rewards = `channel_points/custom_rewards?broadcaster_id=${broadcaster}`;
    if (createCost !== undefined) {
        const result = await helix(rewards, 'POST', {
            title: createViewerReward ? 'Challenge a Viewer' : 'Fight Koru Bot',
            prompt: createViewerReward ? 'Enter the Twitch username of the viewer you want to challenge. The game draws who starts.' :
                'Fight Koru Bot. Wait for your turn, then choose !puños, !patada, !arriesgado, or !magia.',
            is_user_input_required: Boolean(createViewerReward),
            cost: createCost,
            is_enabled: true,
            should_redemptions_skip_request_queue: false
        });
        return { rewardId: result.data[0].id };
    }

    if (!/^[\da-f-]{36}$/i.test(rewardId || '')) throw new Error('Set TWITCH_REWARD_ID to the ID from --create-reward.');
    const modes = new Map([[rewardId, 'bot']]);
    if (viewerRewardId) {
        if (viewerRewardId === rewardId || !/^[\da-f-]{36}$/i.test(viewerRewardId)) {
            throw new Error('TWITCH_VIEWER_REWARD_ID must be a separate reward ID.');
        }
        modes.set(viewerRewardId, 'viewer');
    }

    await Promise.all([...modes].map(async ([id, mode]) => {
        const result = await helix(`${rewards}&only_manageable_rewards=true&id=${id}`);
        const reward = result.data[0];
        if (!reward || reward.should_redemptions_skip_request_queue ||
            (mode === 'viewer' && !reward.is_user_input_required)) {
            throw new Error('Use app-created rewards with request queues enabled and require a username for viewer duels.');
        }
    }));
    const redemptions = id => `channel_points/custom_rewards/redemptions?broadcaster_id=${broadcaster}&reward_id=${id}`;
    return {
        async say(message) {
            const result = await helix('chat/messages', 'POST', {
                broadcaster_id: broadcaster,
                sender_id: broadcaster,
                message
            });
            if (!result.data[0].is_sent) throw new Error(result.data[0].drop_reason?.message || 'Twitch dropped the chat message.');
        },
        async settle(redemption, status) {
            const url = `${redemptions(redemption.reward.id)}&id=${encodeURIComponent(redemption.id)}`;
            for (let attempt = 1; ; attempt++) {
                try {
                    await helix(url, 'PATCH', { status });
                    return;
                } catch (error) {
                    if (error.status === 400 || error.status === 404) {
                        const result = await helix(url);
                        if (result.data[0]?.status?.toUpperCase() === status) return;
                    }
                    if (attempt >= 3 || (error.status && error.status < 500 && error.status !== 429)) throw error;
                    await delay(1000 * attempt);
                }
            }
        },
        listen(game) {
            let current;
            let replacement;
            let stopped = false;
            const chatMessages = new Set();

            function connect(url, handover = false) {
                if (stopped) return;
                const socket = new WebSocket(url);
                let watchdog;
                let keepalive = 20;
                if (handover) replacement = socket;
                else current = socket;

                function resetWatchdog(seconds) {
                    clearTimeout(watchdog);
                    watchdog = setTimeout(() => socket.close(), (seconds + 5) * 1000);
                }
                resetWatchdog(15);

                socket.addEventListener('message', async ({ data }) => {
                    if (stopped || (socket !== current && socket !== replacement)) return;
                    try {
                        const { metadata, payload } = JSON.parse(data);
                        resetWatchdog(keepalive);
                        switch (metadata.message_type) {
                            case 'session_welcome': {
                                keepalive = payload.session.keepalive_timeout_seconds ?? keepalive;
                                resetWatchdog(keepalive);
                                if (handover) {
                                    const previous = current;
                                    current = socket;
                                    replacement = undefined;
                                    previous?.close();
                                    return;
                                }
                                const transport = { method: 'websocket', session_id: payload.session.id };
                                await Promise.all([
                                    ...[...modes.keys()].map(id => helix('eventsub/subscriptions', 'POST', {
                                        type: REDEMPTION_EVENT, version: '1', transport,
                                        condition: { broadcaster_user_id: broadcaster, reward_id: id }
                                    })),
                                    helix('eventsub/subscriptions', 'POST', {
                                        type: CHAT_EVENT, version: '1', transport,
                                        condition: { broadcaster_user_id: broadcaster, user_id: broadcaster }
                                    })
                                ]);
                                console.log(`Listening for redemptions and chat in ${identity.login}.`);
                                const pending = [];
                                for (const [id, mode] of modes) {
                                    let cursor;
                                    do {
                                        const page = await helix(`${redemptions(id)}&status=UNFULFILLED&sort=OLDEST${cursor ? `&after=${encodeURIComponent(cursor)}` : ''}`);
                                        if (socket !== current) return;
                                        pending.push(...page.data.map(event => ({ ...event, mode })));
                                        cursor = page.pagination?.cursor;
                                    } while (cursor);
                                }
                                pending.sort((a, b) => Date.parse(a.redeemed_at) - Date.parse(b.redeemed_at)).forEach(game.redeem);
                                break;
                            }
                            case 'session_reconnect':
                                if (!replacement) connect(payload.session.reconnect_url, true);
                                break;
                            case 'notification': {
                                const event = payload.event;
                                if (metadata.subscription_type === REDEMPTION_EVENT && event.status === 'unfulfilled' && modes.has(event.reward.id)) {
                                    game.redeem({ ...event, mode: modes.get(event.reward.id) });
                                }
                                if (metadata.subscription_type === CHAT_EVENT && !chatMessages.has(event.message_id)) {
                                    chatMessages.add(event.message_id);
                                    if (chatMessages.size > 2000) chatMessages.delete(chatMessages.values().next().value);
                                    game.command(event.chatter_user_id, event.message.text, event.chatter_user_login);
                                }
                                break;
                            }
                            case 'revocation':
                                throw new Error(`Twitch revoked ${payload.subscription.type}: ${payload.subscription.status}`);
                        }
                    } catch (error) {
                        console.error(error.message);
                        socket.close();
                    }
                });
                socket.addEventListener('error', () => console.error('Twitch EventSub WebSocket error.'));
                socket.addEventListener('close', () => {
                    clearTimeout(watchdog);
                    if (socket === replacement) {
                        replacement = undefined;
                        current?.close();
                    }
                    if (socket !== current) return;
                    current = undefined;
                    if (!replacement) setTimeout(() => connect(EVENTSUB_URL), 5000);
                });
            }

            const validationTimer = setInterval(async () => {
                try {
                    const response = await validate();
                    if (response.status !== 401) return;
                    stopped = true;
                    clearInterval(validationTimer);
                    current?.close();
                    replacement?.close();
                    console.error('Twitch authorization expired or was revoked. Update TWITCH_ACCESS_TOKEN and restart.');
                } catch (error) {
                    console.error(`Twitch token validation failed: ${error.message}`);
                }
            }, 3600000);
            validationTimer.unref();
            connect(EVENTSUB_URL);
        }
    };
};
