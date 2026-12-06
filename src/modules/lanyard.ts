import tippy from 'tippy.js';
import { CONFIG } from '../config';
import { formatTime, showToast } from './utils';
import { ytPlayer, updateBgmTitle, bgmCoverImg } from './youtube';

const statusColors: Record<string, string> = { online: '#a6da95', idle: '#f9e2af', dnd: '#f38ba8', offline: '#a6adc8' };

// Menu chọn "Open in YouTube Music" / "Play here" cho nút Listen on YouTube Music
let activeListenMenu: { el: HTMLElement; anchor: HTMLElement; cleanup: () => void } | null = null;

function closeListenMenu() {
    if (!activeListenMenu) return;
    const { el, cleanup } = activeListenMenu;
    activeListenMenu = null;
    cleanup();
    el.classList.remove('show');
    setTimeout(() => el.remove(), 150);
}

function showListenMenu(anchor: HTMLElement, url: string, onPlay: () => void) {
    // Bấm lại cùng nút → đóng menu
    if (activeListenMenu) {
        const sameAnchor = activeListenMenu.anchor === anchor;
        closeListenMenu();
        if (sameAnchor) return;
    }

    const menu = document.createElement('div');
    menu.className = 'rp-listen-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = `
        <button type="button" role="menuitem" class="rp-listen-option" id="rp-listen-open">
            <svg class="ytm-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#FF0000"/><circle cx="12" cy="12" r="6.6" fill="none" stroke="#fff" stroke-width="1.3"/><path d="M10.1 9.1v5.8l4.9-2.9z" fill="#fff"/></svg><span>Open in YouTube Music</span>
        </button>
        <button type="button" role="menuitem" class="rp-listen-option" id="rp-listen-here">
            <i class="fa-solid fa-headphones"></i><span>Play here</span>
        </button>`;
    document.body.appendChild(menu);

    // Đặt vị trí ngay dưới nút (lật lên trên nếu thiếu chỗ)
    const r = anchor.getBoundingClientRect();
    const mw = Math.max(r.width, menu.offsetWidth);
    const mh = menu.offsetHeight;
    let left = r.left + r.width / 2 - mw / 2;
    left = Math.min(Math.max(8, left), window.innerWidth - mw - 8);
    let top = r.bottom + 6;
    if (top + mh > window.innerHeight - 8) top = r.top - mh - 6;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.style.minWidth = `${r.width}px`;

    menu.querySelector('#rp-listen-open')?.addEventListener('click', () => {
        window.open(url, '_blank', 'noopener');
        closeListenMenu();
    });
    menu.querySelector('#rp-listen-here')?.addEventListener('click', () => {
        onPlay();
        closeListenMenu();
    });

    const onDocClick = (e: MouseEvent) => {
        if (!menu.contains(e.target as Node) && e.target !== anchor && !anchor.contains(e.target as Node)) closeListenMenu();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { closeListenMenu(); anchor.focus(); } };
    const onScroll = () => closeListenMenu();
    document.addEventListener('click', onDocClick, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);

    activeListenMenu = {
        el: menu,
        anchor,
        cleanup: () => {
            document.removeEventListener('click', onDocClick, true);
            document.removeEventListener('keydown', onKey);
            window.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', onScroll);
        },
    };

    requestAnimationFrame(() => menu.classList.add('show'));
    (menu.querySelector('#rp-listen-open') as HTMLElement)?.focus({ preventScroll: true });
}

export async function initLanyard() {
    try {
        const res = await fetch(`https://api.lanyard.rest/v1/users/${CONFIG.DISCORD_ID}`);
        const json = await res.json();
        if (json.success) {
            updatePresence(json.data);
            connectWS();
        }
    } catch (e) { console.error("Lanyard init failed", e); }
}

function connectWS() {
    const ws = new WebSocket('wss://api.lanyard.rest/socket');
    let hb: any;
    ws.onopen = () => ws.send(JSON.stringify({ op: 2, d: { subscribe_to_id: CONFIG.DISCORD_ID } }));
    ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.op === 1) hb = setInterval(() => ws.send(JSON.stringify({ op: 3 })), msg.d.heartbeat_interval);
        if (msg.t === 'INIT_STATE' || msg.t === 'PRESENCE_UPDATE') updatePresence(msg.d);
    };
    ws.onclose = () => { clearInterval(hb); setTimeout(connectWS, 5000); };
}

export function updatePresence(d: any) {
    if (!d?.discord_user) return;
    const u = d.discord_user;

    if (d.kv && typeof d.kv === 'object') {
        const prevKv = JSON.stringify(latestKv);
        latestKv = d.kv;
        if (latestProfileJson && Array.isArray(latestProfileJson.badges) && JSON.stringify(latestKv) !== prevKv) {
            renderBadges(latestProfileJson.badges, latestProfileJson);
        }
    }

    const activityCard = document.getElementById('activity-card-container');
    const spotifyBox = document.getElementById('spotify-box');
    const gameBox = document.getElementById('game-box');
    const skeletonBox = document.getElementById('skeleton-box');
    const infoBox = document.querySelector('.activity-box');

    // Add fade out transition
    if (activityCard) activityCard.classList.add('fade-transition');
    if (infoBox) infoBox.classList.add('fade-transition');

    setTimeout(() => {
        // Avatar
        const av = u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${u.avatar.startsWith('a_') ? 'gif' : 'png'}?size=256` : `https://cdn.discordapp.com/embed/avatars/0.png`;
        (document.getElementById('avatar') as HTMLImageElement).src = av;
        (document.getElementById('discord-avatar') as HTMLImageElement).src = av;

        // Avatar Decoration
        const adEl = document.getElementById('avatar-decoration') as HTMLImageElement;
        const isReduced = document.body.classList.contains('reduced-motion');
        
        // Store user data globally for toggles
        (window as any).currentUserData = u;

        if (u.avatar_decoration_data && u.avatar_decoration_data.asset) {
            let assetUrl = `https://cdn.discordapp.com/avatar-decoration-presets/${u.avatar_decoration_data.asset}.png?size=256`;
            if (isReduced && u.avatar_decoration_data.sku_id) {
                assetUrl = `https://cdn.discordapp.com/media/v1/collectibles-shop/${u.avatar_decoration_data.sku_id}/static`;
            }
            if(adEl) {
                adEl.src = assetUrl;
                adEl.classList.remove('hidden');
            }
        } else {
            if(adEl) adEl.classList.add('hidden');
        }

        // Nameplate Effect in Activity Box
        const np = u.collectibles?.nameplate;
        const videoEl = document.getElementById('nameplate-video') as HTMLVideoElement;
        const imgEl = document.getElementById('nameplate-img') as HTMLImageElement;
        const effectContainer = document.getElementById('nameplate-effect');
        
        (window as any).currentNameplateData = np;
        
        if (np && np.sku_id && videoEl && imgEl && effectContainer) {
            const videoSrc = `https://cdn.discordapp.com/media/v1/collectibles-shop/${np.sku_id}/video.webm`;
            const staticSrc = './assets/img/static.webp';
            
            videoEl.pause();
            videoEl.src = '';
            videoEl.load();
            imgEl.src = '';
            videoEl.classList.add('hidden');
            imgEl.classList.add('hidden');
            
            if (isReduced) {
                imgEl.src = staticSrc;
                imgEl.classList.remove('hidden');
                imgEl.onerror = () => effectContainer.classList.add('hidden');
            } else {
                videoEl.src = videoSrc;
                videoEl.classList.remove('hidden');
                videoEl.load();
                videoEl.play().catch(() => {});
                videoEl.onerror = () => {
                    videoEl.classList.add('hidden');
                    imgEl.src = staticSrc;
                    imgEl.classList.remove('hidden');
                    imgEl.onerror = () => effectContainer.classList.add('hidden');
                };
            }
            effectContainer.classList.remove('hidden');
        } else if (effectContainer) {
            effectContainer.classList.add('hidden');
        }

        const nameplateEl = document.getElementById('nameplate');
        if (nameplateEl) nameplateEl.classList.add('hidden');

        // Status Dot & Text
        const s = d.discord_status || 'offline';
        const dot = document.getElementById('status-dot');
        if(dot) {
            dot.className = `status-dot ${s}`;
            dot.style.backgroundColor = ''; 
        }
        const statusText = document.getElementById('discord-status-text');
        if(statusText) {
            statusText.textContent = s.toUpperCase();
            statusText.style.color = statusColors[s] || statusColors.offline;
        }

        // Remove skeleton loader classes
        document.querySelectorAll('.skeleton').forEach(el => {
            el.classList.remove('skeleton');
            if ((el as HTMLElement).style.width) (el as HTMLElement).style.width = 'auto';
            if ((el as HTMLElement).style.height) (el as HTMLElement).style.height = 'auto';
        });

        // Custom Status (Type 4)
        const cs = d.activities?.find((a: any) => a.type === 4);
        const customStatusEl = document.getElementById('discord-custom-status');
        if (customStatusEl) {
            if (cs) {
                let html = '';
                if (cs.emoji) {
                    if (cs.emoji.id) {
                        const ext = cs.emoji.animated ? 'gif' : 'webp';
                        html += `<img src="https://cdn.discordapp.com/emojis/${cs.emoji.id}.${ext}?size=48&quality=lossless" class="custom-status-emoji" alt="${cs.emoji.name}"> `;
                    } else if (cs.emoji.name) {
                        html += cs.emoji.name + ' ';
                    }
                }
                if (cs.state) {
                    const textSpan = document.createElement('span');
                    textSpan.textContent = cs.state;
                    html += textSpan.innerHTML;
                }
                customStatusEl.innerHTML = html || "Just chilling.";
            } else {
                customStatusEl.textContent = "Just chilling.";
            }
        }

        // Rich Presence Logic
        const gameActivity = d.activities?.find((a: any) => a.type !== 4);

        if ((window as any).spotifyInterval) clearInterval((window as any).spotifyInterval);

        if (d.spotify && activityCard && spotifyBox && gameBox) {
            spotifyBox.classList.remove('hidden');
            gameBox.classList.add('hidden');
            if (skeletonBox) skeletonBox.classList.add('hidden');
            
            (document.getElementById('sp-art') as HTMLImageElement).src = d.spotify.album_art_url;
            (document.getElementById('sp-song') as HTMLElement).textContent = d.spotify.song;
            (document.getElementById('sp-artist') as HTMLElement).textContent = d.spotify.artist;
            
            const spFill = document.getElementById('sp-progress-fill');
            const spCurrent = document.getElementById('sp-time-current');
            const spTotal = document.getElementById('sp-time-total');
            
            if (d.spotify.timestamps?.start && d.spotify.timestamps?.end) {
                const startMs = d.spotify.timestamps.start;
                const endMs = d.spotify.timestamps.end;
                const totalSec = Math.max(0, Math.floor((endMs - startMs) / 1000));
                if (spTotal) spTotal.textContent = formatTime(totalSec);
                
                const updateSpotify = () => {
                    const now = Date.now();
                    const currentSec = Math.max(0, Math.min(totalSec, Math.floor((now - startMs) / 1000)));
                    const percent = totalSec > 0 ? (currentSec / totalSec) * 100 : 0;
                    if (spCurrent) spCurrent.textContent = formatTime(currentSec);
                    if (spFill) spFill.style.width = `${percent}%`;
                };
                updateSpotify();
                (window as any).spotifyInterval = setInterval(updateSpotify, 1000);
            }
            
        } else if (gameActivity && activityCard && gameBox && spotifyBox) {
            gameBox.classList.remove('hidden');
            spotifyBox.classList.add('hidden');
            if (skeletonBox) skeletonBox.classList.add('hidden');
            
            const rpHeader = document.getElementById('rp-header');
            let headerHTML = '<i class="fa-solid fa-gamepad"></i> PLAYING A GAME';
            if (gameActivity.type === 1) headerHTML = '<i class="fa-solid fa-video"></i> STREAMING';
            else if (gameActivity.type === 2) headerHTML = '<i class="fa-solid fa-music"></i> LISTENING TO MUSIC';
            else if (gameActivity.type === 3) headerHTML = '<i class="fa-solid fa-tv"></i> WATCHING';
            else if (gameActivity.type === 5) headerHTML = '<i class="fa-solid fa-trophy"></i> COMPETING';
            
            if (rpHeader) rpHeader.innerHTML = headerHTML;
            
            (document.getElementById('rp-name') as HTMLElement).textContent = gameActivity.name || "Unknown";
            (document.getElementById('rp-details') as HTMLElement).textContent = gameActivity.details || "";
            (document.getElementById('rp-state') as HTMLElement).textContent = gameActivity.state || "";
            
            const lImg = document.getElementById('rp-large-img') as HTMLImageElement;
            if (lImg) {
                lImg.onerror = function(this: HTMLImageElement) {
                    if (gameActivity.application_id && !this.src.includes('dcdn.dstn.to')) {
                        this.src = `https://dcdn.dstn.to/app-icons/${gameActivity.application_id}?size=256`;
                    } else if (this.src !== av) {
                        this.src = av;
                    }
                };
                if (gameActivity.assets?.large_image) {
                    let assetId = gameActivity.assets.large_image;
                    if (assetId.startsWith('mp:external/')) {
                        lImg.src = `https://media.discordapp.net/external/${assetId.replace('mp:external/', '')}`;
                    } else {
                        lImg.src = `https://cdn.discordapp.com/app-assets/${gameActivity.application_id}/${assetId}.png`;
                    }
                } else if (gameActivity.application_id) {
                    lImg.src = `https://dcdn.dstn.to/app-icons/${gameActivity.application_id}?size=256`;
                } else {
                    lImg.src = av;
                }
            }
            
            const sImg = document.getElementById('rp-small-img') as HTMLImageElement;
            if (sImg) {
                sImg.onerror = function(this: HTMLImageElement) { this.classList.add('hidden'); };
                if (gameActivity.assets?.small_image) {
                    sImg.classList.remove('hidden');
                    let sAssetId = gameActivity.assets.small_image;
                    if (sAssetId.startsWith('mp:external/')) {
                        sImg.src = `https://media.discordapp.net/external/${sAssetId.replace('mp:external/', '')}`;
                    } else {
                        sImg.src = `https://cdn.discordapp.com/app-assets/${gameActivity.application_id}/${sAssetId}.png`;
                    }
                } else {
                    sImg.classList.add('hidden');
                }
            }

            if ((window as any).rpInterval) clearInterval((window as any).rpInterval);
            const timeEl = document.getElementById('rp-time');
            
            if (gameActivity.timestamps?.end || gameActivity.timestamps?.start) {
                const hasEnd = !!gameActivity.timestamps?.end;
                const targetMs = hasEnd ? gameActivity.timestamps.end : gameActivity.timestamps.start;
                
                const updateTime = () => {
                    let diffSeconds = 0;
                    if (hasEnd) {
                        diffSeconds = Math.max(0, Math.floor((targetMs - Date.now()) / 1000));
                    } else {
                        diffSeconds = Math.max(0, Math.floor((Date.now() - targetMs) / 1000));
                    }
                    
                    const h = Math.floor(diffSeconds / 3600);
                    const m = Math.floor((diffSeconds % 3600) / 60);
                    const s = diffSeconds % 60;
                    let txt = '';
                    if (h > 0) txt += `${h}:`;
                    txt += `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
                    
                    if (timeEl) {
                        timeEl.textContent = hasEnd ? `${txt} left` : `${txt} elapsed`;
                    }
                };
                updateTime();
                (window as any).rpInterval = setInterval(updateTime, 1000);
            } else {
                if (timeEl) timeEl.textContent = "";
            }
            
            const buttonsContainer = document.getElementById('rp-buttons');
            if (gameActivity.buttons && gameActivity.buttons.length > 0) {
                if (buttonsContainer) {
                    buttonsContainer.classList.remove('hidden');
                    buttonsContainer.innerHTML = '';
                    closeListenMenu();
                    gameActivity.buttons.slice(0, 2).forEach((btnText: string) => {
                        const btn = document.createElement('a');
                        btn.className = 'rp-button';
                        btn.target = "_blank";
                        
                        const textLower = btnText.toLowerCase();
                        const isListen = textLower.includes("listen") || textLower.includes("play") || textLower.includes("watch");
                        const isView = textLower.includes("artist") || textLower.includes("channel") || textLower.includes("creator") || textLower.includes("album") || textLower.includes("view");
                        const isRead = textLower.includes("read");
                        
                        if (isListen) {
                            btn.innerHTML = `<i class="fa-solid fa-headphones"></i> ${btnText}`;
                        } else if (isView) {
                            btn.innerHTML = `<i class="fa-solid fa-arrow-up-right-from-square"></i> ${btnText}`;
                        } else if (isRead) {
                            btn.innerHTML = `<i class="fa-solid fa-book-open"></i> ${btnText}`;
                        } else {
                            btn.textContent = btnText;
                        }
                        
                        let url: string | null = null;
                        if (isListen || isRead) {
                            url = gameActivity.details_url || gameActivity.state_url;
                        } else {
                            url = gameActivity.state_url || gameActivity.details_url;
                        }
                        
                        if (url) {
                            btn.href = url;
                            if (isListen) {
                                function extractVideoID(url: string) {
                                    const regExp = /^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
                                    const match = url.match(regExp);
                                    return match;
                                }
                                const match = extractVideoID(url);
                                const vid = match && match[2].length === 11 ? match[2] : null;
                                if (vid) {
                                    const playHere = () => {
                                        if(ytPlayer && typeof ytPlayer.loadVideoById === 'function') {
                                            ytPlayer.loadVideoById(vid);
                                        } 
                                        updateBgmTitle(gameActivity.details || gameActivity.name);
                                        if (bgmCoverImg && lImg) bgmCoverImg.src = lImg.src;
                                    };
                                    // "Listen along" / "Listen on YouTube Music" → hiện menu chọn: mở YTM hoặc nghe trực tiếp
                                    // Các nút listen khác → vừa mở link vừa phát trong web
                                    const isListenAlong = textLower.includes("along");
                                    const isYTM = textLower.includes("youtube music") || textLower.includes("ytm");
                                    const linkUrl = url;
                                    btn.onclick = (e) => {
                                        if (isYTM || isListenAlong) {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            showListenMenu(btn, linkUrl, playHere);
                                            return;
                                        }
                                        playHere();
                                    };
                                }
                            }
                        } else {
                            btn.onclick = (e) => {
                                e.preventDefault();
                                showToast(`<i class="fa-solid fa-circle-exclamation" style="color: var(--c-yellow);"></i> Discord API hides this link for privacy!`);
                            };
                        }
                        buttonsContainer.appendChild(btn);
                    });
                }
            } else {
                if (buttonsContainer) buttonsContainer.classList.add('hidden');
            }
            
        } else {
            if (spotifyBox) spotifyBox.classList.add('hidden');
            if (gameBox) gameBox.classList.add('hidden');
            if (skeletonBox) skeletonBox.classList.add('hidden');
        }

        syncActivityCardVisibility();

        requestAnimationFrame(() => {
            if (activityCard) activityCard.classList.remove('fade-transition');
            if (infoBox) infoBox.classList.remove('fade-transition');
        });
    }, 300);
}

interface GameMeta {
    id: string;
    name: string;
    cover_image?: string | null;
    icon?: string | null;
    steam?: string | null;
    ts: number;
}

const APPS_CACHE_KEY = 'akari_discord_apps_v2';
const APPS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
let lastBadgesSig = '';
let lastWidgetsSig = '';
let lastExtendedFetchMs = 0;
let latestKv: Record<string, string> = {};
let latestProfileJson: any = null;

const BADGE_TIER_CACHE_KEY = 'akari_badge_tier_cache_v1';

// Verified badge tier milestones keyed by Discord badge icon hash
const BADGE_ICON_TIERS: Record<string, string> = {
    '852c0e2f5d2d73e75b1eabb286417acf': 'Standout · 75+ hrs streamed',
    '452bbe19d924544ab70cfd8f3cc0e446': 'Committed · 75+ hrs played',
    '269355d438e62bd1f45e127b34459caf': 'Serious · 150+ hrs played',
    '2ec2aa257c6fa9adb68c79b7b98b39a2': 'Universalist (Mythic) · 109 games',
};

// Official 10-tier milestone progression for Discord activity badges (used to auto-detect future level-ups)
const PROGRESSIVE_BADGE_TIERS: Record<string, readonly string[]> = {
    game_time: [
        'Casual · 1+ hr played',
        'Recreational · 5+ hrs played',
        'Dedicated · 20+ hrs played',
        'Committed · 75+ hrs played',
        'Serious · 150+ hrs played',
        'Devoted · 300+ hrs played',
        'Seasoned · 500+ hrs played',
        'Ironclad · 1,000+ hrs played',
        'Unshakeable · 2,000+ hrs played',
        'Eternal · 5,000+ hrs played',
    ],
    streaming: [
        'Newcomer · 1+ hr streamed',
        'Fledgling · 5+ hrs streamed',
        'Breakout · 20+ hrs streamed',
        'Standout · 75+ hrs streamed',
        'Trendsetter · 150+ hrs streamed',
        'Headliner · 300+ hrs streamed',
        'Star · 500+ hrs streamed',
        'Sensation · 1,000+ hrs streamed',
        'Visionary · 2,000+ hrs streamed',
        'Phenomenon · 5,000+ hrs streamed',
    ],
    game_variety: [
        'Sampler · 2+ games played',
        'Dabbler · 5+ games played',
        'Enthusiast · 10+ games played',
        'Ranger · 15+ games played',
        'Explorer · 20+ games played',
        'Adventurer · 30+ games played',
        'Voyager · 40+ games played',
        'Maverick · 60+ games played',
        'Polymath · 80+ games played',
        'Universalist (Mythic) · 100+ games',
    ],
};

const ACCOUNT_AGE_TIERS = [
    '',
    'Seed',
    'Sprout',
    'Bud',
    'Sapling',
    'Blossom',
    'Redwood',
    'Sequoia',
    'Bristlecone',
    'Stromatolite',
    'Primordial',
];

const GAME_FALLBACK_LINKS: Record<string, string> = {
    '700136079562375258': 'https://playvalorant.com/',
    '1402418491272986635': 'https://www.minecraft.net/',
    '1121201675240210523': 'https://hsr.hoyoverse.com/',
    '762434991303950386': 'https://genshin.hoyoverse.com/',
    '1402418239342120960': 'https://osu.ppy.sh/',
};

const WIDGET_TAG_LABELS: Record<string, { label: string; icon: string }> = {
    love_it: { label: 'Love it', icon: 'fa-solid fa-heart' },
    kind_of_love_it: { label: 'Kind of like it', icon: 'fa-solid fa-thumbs-up' },
    like_it: { label: 'Like it', icon: 'fa-solid fa-thumbs-up' },
    expert: { label: 'Expert', icon: 'fa-solid fa-award' },
    experienced: { label: 'Experienced', icon: 'fa-solid fa-star' },
    casual: { label: 'Casual', icon: 'fa-solid fa-gamepad' },
    better_than_you: { label: 'Better than you', icon: 'fa-solid fa-award' },
    want_to_play: { label: 'Want to play', icon: 'fa-solid fa-bookmark' },
};

function attachDiscordTippy(el: Element, htmlContent: string) {
    if ((el as any)._tippy) (el as any)._tippy.destroy();
    tippy(el, {
        content: htmlContent,
        allowHTML: true,
        theme: 'discord',
        animation: 'scale-subtle',
        placement: 'top',
        arrow: true,
    });
}

function escapeHtml(s: string): string {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}

function readCachedBadgeTiers(): Record<string, string> {
    try {
        const raw = localStorage.getItem(BADGE_TIER_CACHE_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

function saveCachedBadgeTier(iconHash: string, label: string) {
    try {
        const cache = readCachedBadgeTiers();
        cache[iconHash] = label;
        localStorage.setItem(BADGE_TIER_CACHE_KEY, JSON.stringify(cache));
    } catch {}
}

function classifyBadgeTierIndex(meanH: number, avgS: number): number {
    if ((avgS < 58 && meanH >= 185 && meanH <= 215) || avgS <= 15) return 0;
    if (meanH >= 75 && meanH < 120) return 1;
    if (meanH >= 120 && meanH < 160) return 2;
    if (meanH >= 160 && meanH < 188) return 3;
    if (meanH >= 188 && meanH < 204) return 4;
    if (meanH >= 204 && meanH < 240) return 5;
    if (meanH >= 240 && meanH < 282) return 6;
    if (meanH >= 282 && meanH < 326) return 7;
    if (meanH >= 326 || meanH < 15) return 8;
    return 9;
}

/** Auto-detect the badge milestone tier from a CORS-enabled badge PNG when a user levels up to an unmapped icon hash. */
function detectBadgeTierByIcon(badgeId: string, badgeTitle: string, iconHash: string, imgEl: HTMLImageElement) {
    const tiers = PROGRESSIVE_BADGE_TIERS[badgeId];
    if (!tiers || !iconHash) return;

    const probe = new Image();
    probe.crossOrigin = 'anonymous';
    probe.onload = () => {
        try {
            const w = Math.min(64, probe.naturalWidth || 32);
            const h = Math.min(64, probe.naturalHeight || 32);
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.drawImage(probe, 0, 0, w, h);
            const data = ctx.getImageData(0, 0, w, h).data;

            let sumS = 0;
            let count = 0;
            let sumSin = 0;
            let sumCos = 0;
            for (let i = 0; i < data.length; i += 4) {
                if (data[i + 3] < 180) continue;
                const r = data[i] / 255;
                const g = data[i + 1] / 255;
                const b = data[i + 2] / 255;
                const max = Math.max(r, g, b);
                const min = Math.min(r, g, b);
                const l = ((max + min) / 2) * 100;
                if (l < 15 || l > 92) continue;

                let s = 0;
                let hue = 0;
                if (max !== min) {
                    const d = max - min;
                    s = (l > 50 ? d / (2 - max - min) : d / (max + min)) * 100;
                    if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) / 6;
                    else if (max === g) hue = ((b - r) / d + 2) / 6;
                    else hue = ((r - g) / d + 4) / 6;
                }
                sumS += s;
                count++;
                if (s >= 18) {
                    const rad = hue * 2 * Math.PI;
                    sumSin += Math.sin(rad) * s;
                    sumCos += Math.cos(rad) * s;
                }
            }
            if (!count) return;
            const avgS = sumS / count;
            let meanH = (Math.atan2(sumSin, sumCos) * 180) / Math.PI;
            if (meanH < 0) meanH += 360;

            const idx = classifyBadgeTierIndex(meanH, avgS);
            const resolved = tiers[idx];
            if (!resolved) return;

            saveCachedBadgeTier(iconHash, resolved);
            const nextTip = `${escapeHtml(badgeTitle)}<br><span style="opacity:.75;font-size:0.75rem">${escapeHtml(resolved)}</span>`;
            imgEl.setAttribute('data-tippy-content', nextTip);
            attachDiscordTippy(imgEl, nextTip);
        } catch {}
    };
    probe.src = `https://media.discordapp.net/badge-icons/${iconHash}.png`;
}

function getAccountAgeDetail(): string {
    try {
        const createdMs = Number((BigInt(CONFIG.DISCORD_ID) >> 22n) + 1420070400000n);
        const created = new Date(createdMs);
        const years = Math.max(1, Math.floor((Date.now() - createdMs) / (365.25 * 24 * 3600 * 1000)));
        const tierName = ACCOUNT_AGE_TIERS[Math.min(years, ACCOUNT_AGE_TIERS.length - 1)] || 'Primordial';
        const dateStr = created.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        return `Account Age · ${tierName}<br><span style="opacity:.75;font-size:0.75rem">${years} ${years === 1 ? 'Year' : 'Years'} · Since ${dateStr}</span>`;
    } catch {
        return 'Account Age';
    }
}

function renderBadges(badges: any[], _profileJson?: any) {
    const row = document.getElementById('discord-badges-row');
    if (!row || !Array.isArray(badges) || badges.length === 0) return;

    const sig = JSON.stringify({ badges, kv: latestKv });
    if (sig === lastBadgesSig) return;
    lastBadgesSig = sig;

    row.innerHTML = '';
    badges.forEach((b) => {
        if (!b?.icon && !b?.simple_icon_url) return;
        const img = document.createElement('img');
        img.className = 'profile-badge';
        img.alt = b.description || b.id || 'Badge';
        const pngUrl = b.icon ? `https://cdn.discordapp.com/badge-icons/${b.icon}.png` : '';
        img.src = pngUrl || b.simple_icon_url;
        img.onerror = () => {
            if (b.simple_icon_url && img.src !== b.simple_icon_url) {
                img.src = b.simple_icon_url;
            } else {
                img.classList.add('hidden');
            }
        };

        let tip = escapeHtml(b.description || b.id || '');
        const kvVal = b.id && latestKv[b.id] ? String(latestKv[b.id]).trim() : '';
        const cachedTiers = readCachedBadgeTiers();
        const tierLabel = b.icon ? (BADGE_ICON_TIERS[b.icon] || cachedTiers[b.icon] || '') : '';
        const needsAutoTier = !kvVal && !tierLabel && b.icon && !!PROGRESSIVE_BADGE_TIERS[b.id];
        if (kvVal) {
            tip = `${escapeHtml(b.description || b.id || '')}<br><span style="opacity:.75;font-size:0.75rem">${escapeHtml(kvVal)}</span>`;
        } else if (b.id === 'legacy_username' && b.description) {
            const namePart = b.description.replace(/^Originally known as\s+/i, '');
            tip = `Originally known as<br>${escapeHtml(namePart)}`;
        } else if (b.id === 'april_fools_2026') {
            tip = `Last Meadow Online<br>${escapeHtml(b.description || 'Level 100 Reached')}`;
        } else if (b.id === 'orb_profile_badge') {
            tip = `Collected the<br>Orb Profile Badge`;
        } else if (b.id === 'account_age') {
            tip = getAccountAgeDetail();
        } else if (b.id === 'game_variety') {
            tip = `Game Variety<br><span style="opacity:.75;font-size:0.75rem">${escapeHtml(tierLabel || 'Universalist (Mythic) · 109 games')}</span>`;
        } else if (b.id === 'game_time') {
            tip = `Game Time<br><span style="opacity:.75;font-size:0.75rem">${escapeHtml(tierLabel || 'PC Playtime Milestone Badge')}</span>`;
        } else if (b.id === 'streaming') {
            tip = `Streaming<br><span style="opacity:.75;font-size:0.75rem">${escapeHtml(tierLabel || 'Live Streamer Badge')}</span>`;
        }
        img.setAttribute('data-tippy-content', tip);
        row.appendChild(img);
        attachDiscordTippy(img, tip);
        if (needsAutoTier) {
            detectBadgeTierByIcon(b.id, b.description || b.id, b.icon, img);
        }
    });
}

async function fetchAppsMetadata(gameIds: string[]): Promise<Record<string, GameMeta>> {
    const cache: Record<string, GameMeta> = {};
    try {
        const raw = localStorage.getItem(APPS_CACHE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            const now = Date.now();
            for (const [k, v] of Object.entries<any>(parsed)) {
                if (v && v.name && typeof v.ts === 'number' && now - v.ts < APPS_CACHE_TTL_MS) {
                    cache[k] = v;
                }
            }
        }
    } catch {}

    const missing = gameIds.filter((id) => !cache[id]);
    for (let i = 0; i < missing.length; i += 5) {
        const batch = missing.slice(i, i + 5);
        await Promise.all(
            batch.map(async (id) => {
                try {
                    const res = await fetch(`https://discord.com/api/v10/applications/${id}/rpc`);
                    if (!res.ok) return;
                    const j = await res.json();
                    const steamSku = Array.isArray(j.third_party_skus)
                        ? j.third_party_skus.find((s: any) => s.distributor === 'steam')?.sku || null
                        : null;
                    cache[id] = {
                        id,
                        name: j.name || 'Unknown Game',
                        cover_image: j.cover_image || null,
                        icon: j.icon || null,
                        steam: steamSku,
                        ts: Date.now(),
                    };
                } catch {}
            })
        );
    }

    try {
        localStorage.setItem(APPS_CACHE_KEY, JSON.stringify(cache));
    } catch {}

    return cache;
}

function getGameCoverUrl(meta: GameMeta): string {
    if (meta.cover_image) {
        return `https://cdn.discordapp.com/app-icons/${meta.id}/${meta.cover_image}.webp?size=512&keep_aspect_ratio=true`;
    }
    if (meta.icon) {
        return `https://cdn.discordapp.com/app-icons/${meta.id}/${meta.icon}.webp?size=256`;
    }
    return '';
}

function getGameHref(meta: GameMeta): string | null {
    if (meta.steam) return `https://store.steampowered.com/app/${meta.steam}/`;
    return GAME_FALLBACK_LINKS[meta.id] || null;
}

function renderGameGrid(
    items: Array<{ game_id: string }>,
    apps: Record<string, GameMeta>,
    subEl: HTMLElement | null,
    gridEl: HTMLElement | null,
    countEl: HTMLElement | null
) {
    if (!subEl || !gridEl) return;
    const valid = items.filter((g) => apps[g.game_id] && getGameCoverUrl(apps[g.game_id]));
    if (!valid.length) {
        subEl.classList.add('hidden');
        return;
    }

    if (countEl) countEl.textContent = `(${valid.length})`;
    gridEl.innerHTML = '';

    valid.forEach((g, idx) => {
        const meta = apps[g.game_id];
        const href = getGameHref(meta);
        const tile = document.createElement(href ? 'a' : 'div');
        tile.className = 'fav-game-tile';
        if (href) {
            (tile as HTMLAnchorElement).href = href;
            (tile as HTMLAnchorElement).target = '_blank';
            (tile as HTMLAnchorElement).rel = 'noopener noreferrer';
        }
        const img = document.createElement('img');
        img.src = getGameCoverUrl(meta);
        img.alt = meta.name;
        img.loading = idx < 8 ? 'eager' : 'lazy';
        img.decoding = 'async';
        img.onerror = () => {
            if (meta.icon && meta.cover_image && !img.src.includes(meta.icon)) {
                img.src = `https://cdn.discordapp.com/app-icons/${meta.id}/${meta.icon}.webp?size=256`;
            } else {
                tile.classList.add('hidden');
            }
        };
        tile.appendChild(img);
        gridEl.appendChild(tile);
        attachDiscordTippy(tile, escapeHtml(meta.name));
    });

    subEl.classList.remove('hidden');
}

async function renderGameWidgets(widgets: any[]) {
    if (!Array.isArray(widgets) || widgets.length === 0) return;

    const wSig = JSON.stringify(widgets.map((w) => ({ id: w?.id, u: w?.updated_at, d: w?.data })));
    if (wSig === lastWidgetsSig) return;
    lastWidgetsSig = wSig;

    const byType: Record<string, Array<{ game_id: string; comment?: string; tags?: string[] }>> = {};
    widgets.forEach((w) => {
        const type = w?.data?.type;
        const games = w?.data?.games;
        if (type && Array.isArray(games) && games.length > 0) {
            byType[type] = games;
        }
    });

    const fav = byType.favorite_games || [];
    const played = byType.played_games || [];
    const wishlist = byType.want_to_play_games || [];
    const allIds = [...new Set([...fav, ...played, ...wishlist].map((g) => g.game_id))];
    if (!allIds.length) return;

    const apps = await fetchAppsMetadata(allIds);
    const gamesSection = document.getElementById('games-section');
    const spotlightSub = document.getElementById('spotlight-game-sub');
    const spotlightSlot = document.getElementById('spotlight-game-slot');

    let anyRendered = false;

    if (fav.length > 0 && spotlightSub && spotlightSlot && apps[fav[0].game_id]) {
        const item = fav[0];
        const meta = apps[item.game_id];
        const href = getGameHref(meta);
        spotlightSlot.innerHTML = '';

        const card = document.createElement(href ? 'a' : 'div');
        card.className = 'spotlight-game-card';
        if (href) {
            (card as HTMLAnchorElement).href = href;
            (card as HTMLAnchorElement).target = '_blank';
            (card as HTMLAnchorElement).rel = 'noopener noreferrer';
        }

        const cover = document.createElement('img');
        cover.className = 'spotlight-game-cover';
        cover.src = getGameCoverUrl(meta);
        cover.alt = meta.name;
        cover.decoding = 'async';

        const info = document.createElement('div');
        info.className = 'spotlight-game-info';

        const title = document.createElement('div');
        title.className = 'spotlight-game-title';
        title.textContent = meta.name;
        info.appendChild(title);

        if (item.comment) {
            const note = document.createElement('div');
            note.className = 'spotlight-game-note';
            note.textContent = item.comment;
            info.appendChild(note);
        }

        if (Array.isArray(item.tags) && item.tags.length > 0) {
            const tagsRow = document.createElement('div');
            tagsRow.className = 'spotlight-game-tags';
            item.tags.forEach((rawTag) => {
                const mapped = WIDGET_TAG_LABELS[rawTag] || {
                    label: rawTag.replace(/_/g, ' '),
                    icon: 'fa-solid fa-tag',
                };
                const pill = document.createElement('span');
                pill.className = 'game-tag';
                pill.innerHTML = `<i class="${mapped.icon}" aria-hidden="true"></i> ${escapeHtml(mapped.label)}`;
                tagsRow.appendChild(pill);
            });
            info.appendChild(tagsRow);
        }

        card.appendChild(cover);
        card.appendChild(info);
        spotlightSlot.appendChild(card);
        spotlightSub.classList.remove('hidden');
        anyRendered = true;
    }

    if (played.length > 0) {
        renderGameGrid(
            played,
            apps,
            document.getElementById('played-games-sub'),
            document.getElementById('played-games-grid'),
            document.getElementById('played-games-count')
        );
        anyRendered = true;
    }

    if (wishlist.length > 0) {
        renderGameGrid(
            wishlist,
            apps,
            document.getElementById('wishlist-games-sub'),
            document.getElementById('wishlist-games-grid'),
            document.getElementById('wishlist-games-count')
        );
        anyRendered = true;
    }

    if (anyRendered) {
        if (gamesSection) gamesSection.classList.remove('hidden');
    }
    syncActivityCardVisibility();
}

/** Sync right-hand activity card and divider visibility: show Rich Presence only when active, and hide the divider when games sit alone. */
function syncActivityCardVisibility() {
    const activityCard = document.getElementById('activity-card-container');
    const spotifyBox = document.getElementById('spotify-box');
    const gameBox = document.getElementById('game-box');
    const gamesDivider = document.getElementById('games-divider');
    const gamesSection = document.getElementById('games-section');

    const hasRichPresence =
        (!!spotifyBox && !spotifyBox.classList.contains('hidden')) ||
        (!!gameBox && !gameBox.classList.contains('hidden'));
    const hasGames = !!gamesSection && !gamesSection.classList.contains('hidden');

    if (gamesDivider) {
        gamesDivider.classList.toggle('hidden', !(hasRichPresence && hasGames));
    }
    if (activityCard) {
        activityCard.classList.toggle('hidden', !(hasRichPresence || hasGames));
    }
}

export async function fetchExtendedProfile() {
    try {
        lastExtendedFetchMs = Date.now();
        const res = await fetch(`https://dcdn.dstn.to/profile/${CONFIG.DISCORD_ID}`, { cache: 'no-store' });
        if (!res.ok) return;
        const json = await res.json();
        latestProfileJson = json;
        
        if (json.user && json.user.accent_color) {
            const hex = '#' + json.user.accent_color.toString(16).padStart(6, '0');
            document.documentElement.style.setProperty('--c-lavender', hex);
        }

        if (Array.isArray(json.badges)) {
            renderBadges(json.badges, json);
        }

        if (Array.isArray(json.widgets)) {
            renderGameWidgets(json.widgets).catch((e) => console.error('Failed to render game widgets', e));
        }

        const nameplateEl = document.getElementById('nameplate') as HTMLImageElement;
        const np = json.user?.collectibles?.nameplate;
        if (nameplateEl && np) {
            let src = '';
            if (np.asset && np.palette) {
                src = `https://cdn.discordapp.com/${np.asset}${np.palette}.png`;
            } else if (np.asset) {
                src = `https://cdn.discordapp.com/${np.asset}default.png`;
            } else if (np.palette) {
                src = `https://cdn.discordapp.com/nameplates/${np.palette}.png`;
            }
            
            const skuSrc = np.sku_id ? `https://cdn.discordapp.com/media/v1/collectibles-shop/${np.sku_id}/static` : '';
            
            if (src) {
                nameplateEl.src = src;
                nameplateEl.classList.remove('hidden');
                nameplateEl.onerror = () => {
                    if (skuSrc) {
                        nameplateEl.src = skuSrc;
                        nameplateEl.onerror = () => { nameplateEl.classList.add('hidden'); };
                    } else {
                        nameplateEl.classList.add('hidden');
                    }
                };
            } else if (skuSrc) {
                nameplateEl.src = skuSrc;
                nameplateEl.classList.remove('hidden');
                nameplateEl.onerror = () => nameplateEl.classList.add('hidden');
            } else {
                nameplateEl.classList.add('hidden');
            }
        }
    } catch (e) {
        console.error("Failed to fetch extended profile", e);
    }
}

export function initExtendedProfilePolling() {
    setInterval(() => {
        if (!document.hidden) fetchExtendedProfile();
    }, 180_000);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && Date.now() - lastExtendedFetchMs > 20_000) {
            fetchExtendedProfile();
        }
    });
}
