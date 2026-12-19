'use strict';
/* Base Run Go app, first release. Every change goes through a database function that checks
   who is asking; this file only shows what the database returns. */

const CFG = window.TB_CONFIG || {};
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = n => `<svg class="ic2" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[n] || ''}"/></svg>`;

/* ---------- talking to the database ---------- */
const API = window.TB_API || (!window.supabase ? null : (() => {
  const sb = supabase.createClient(CFG.url, CFG.key, { auth: { flowType: 'implicit', detectSessionInUrl: true, persistSession: true } });
  const need = ({ data, error }) => { if (error) throw new Error(error.message || 'Something went wrong'); return data; };
  return {
    session: async () => need(await sb.auth.getSession()).session,
    signIn: async (email, redirect) => need(await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect, shouldCreateUser: true } })),
    signOut: async () => { await sb.auth.signOut(); },
    rpc: async (fn, args) => need(await sb.rpc(fn, args || {})),
    list: async table => need(await sb.from(table).select('*')),
    upload: async (path, file) => need(await sb.storage.from('share').upload(path, file, { contentType: file.type, cacheControl: '31536000' })),
    fileUrl: path => CFG.url + '/storage/v1/object/public/share/' + path
  };
})());

/* ---------- state ---------- */
const S = {
  state: 'loading', me: null, staff: false, points: 0, tab: 'home', view: null, form: {}, busy: false,
  base: [], teams: [], lists: [], settings: {}, actions: [], signups: [], pts: [], posts: [], kits: [], kitFiles: {},
  fold: { rest: true }, q: '', afilter: 'all', sentTo: '', hub: null
};
const JOIN_KEY = 'tb_join';
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { } } };

const DEFAULT_SCRIPTS = {
  hello: "Hi {first}, it's {me}. I'm supporting Karim Marshall in the April 6 special election for the Ward 4 Council seat. Do you have a minute for me to tell you why?",
  followup: "Hi {first}, it's {me} again. Just following up on my note about Karim Marshall and the April 6 special election in Ward 4. Happy to answer any questions.",
  event: "Hi {first}, it's {me}. Karim Marshall's campaign has some events coming up in Ward 4. Want me to send you the details?",
  group: "Hi all, it's {me}. I'm supporting Karim Marshall in the April 6 special election for the Ward 4 Council seat. Happy to tell you why if you're interested.",
  post: "I'm supporting Karim Marshall for the Ward 4 Council seat in the April 6 special election. Ask me why. #Marshall4Ward4 #Working4ThePeople"
};
const ST = { new: ['Not reached yet', ''], reached: ['Talked', 'blue'], first: ['Will rank Karim first', 'good'], second: ['Will rank Karim second', 'two'] };
const INT = [['yes', 'Wants to learn more'], ['some', 'Showed interest'], ['quiet', 'No reply yet'], ['no', 'Not interested']];
const PLAT = [['ig', 'Instagram', 'camera'], ['fb', 'Facebook', 'users'], ['nd', 'Nextdoor', 'home'], ['x', 'X', 'hash'], ['bsky', 'Bluesky', 'cloud'], ['board', 'Community board', 'list']];
const DID = [['react', 'Liked or reacted'], ['comment', 'Commented'], ['ask', 'Asked to learn more'], ['dm', 'Messaged me about it']];
const ATYPES = { social: 'Share online', mg: 'Meet-and-greet', listen: 'Listening session', canvass: 'Door knocking', phone: 'Phone bank', sign: 'Collect signatures', yard: 'Yard signs', palm: 'Hand out palm cards', support: 'Event support', fund: 'Fundraising', gotv: 'Get out the vote', host: 'Host a meet-and-greet' };
const PKIND = { msg: 'Message sent', reach: 'Talked with someone', rank: 'Will rank Karim', post: 'Post shared', rsvp: 'Signed up', attend: 'Took part', connect: 'Connection', plan: 'Plan to vote', voted: 'Voted' };
const VIA = { text: 'Text', call: 'Call', person: 'In person', group: 'Group message' };

/* ---------- small helpers ---------- */
const nm = c => c.preferred_name || c.first_name;
const full = c => (c.first_name + ' ' + (c.last_name || '')).trim();
const sent = c => (c.log || []).filter(o => !o.offline).length;
const canMsg = c => !c.oth && !c.hold && c.interest !== 'no';
const grpOf = c => !canMsg(c) ? 'rest' : c.status !== 'new' ? 'talk' : sent(c) > 0 ? 'wait' : 'next';
const withK = c => c.status === 'first' || c.status === 'second';
const day = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const when = t => new Date(t).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const cfg = k => S.settings[k];
const pt = k => (cfg('points') || {})[k] ?? 0;
const list = kind => S.lists.filter(l => l.kind === kind);
const script = k => ((cfg('scripts') || {})[k]) || DEFAULT_SCRIPTS[k] || '';
const myName = () => S.me ? (S.me.preferred_name || S.me.first_name) : '';
const fill = (t, c) => t.replace(/\{first\}/g, c ? nm(c) : 'there').replace(/\{me\}/g, myName());
const byId = id => S.base.find(c => c.id === id);
const mine = rows => rows.filter(r => r.supporter_id === S.me.id);
const vname = m => m.first + (m.mi ? ' ' + m.mi + '.' : '') + ' ' + m.last + (m.suffix ? ' ' + m.suffix : '');
const others = w => !w.length ? 'No other registered voters at that home' : 'Lives with ' + (w.length > 1 ? w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1] : w[0]);
const fmtPhone = p => p ? `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}` : '';
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const smsOne = (phone, body) => 'sms:+1' + phone + (isIOS ? '&' : '?') + 'body=' + encodeURIComponent(body);
const smsGroup = (phones, body) => isIOS
  ? 'sms:/open?addresses=' + phones.map(p => '+1' + p).join(',') + '&body=' + encodeURIComponent(body)
  : 'sms:' + phones.map(p => '+1' + p).join(',') + '?body=' + encodeURIComponent(body);
const F = k => S.form[k] ?? '';
const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`;
const ptsB = (n, inp) => n ? `<span class="pts${inp ? ' inp' : ''}">+${n}</span>` : '';

let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3200); }

function level() {
  const L = cfg('levels') || [[0, 'Getting started', '']]; let i = 0;
  L.forEach((l, k) => { if (S.points >= l[0]) i = k; });
  const next = L[i + 1];
  return { name: L[i][1], next, pct: next ? Math.round(100 * (S.points - L[i][0]) / (next[0] - L[i][0])) : 100 };
}

/* ---------- loading ---------- */
async function boot() {
  if (!API) { S.state = 'error'; S.err = 'Part of the app did not download. Check your connection and try again.'; return render(); }
  const join = new URLSearchParams(location.search).get('join');
  if (join) store.set(JOIN_KEY, join);
  let session = null;
  try { session = await API.session(); } catch (e) { }
  if (!session) { S.state = 'out'; return render(); }
  try { await refresh(); } catch (e) { S.state = 'error'; S.err = e.message; }
  render();
}
async function refresh() {
  const r = await API.rpc('me');
  S.state = r.state; S.me = r.me || null; S.staff = !!r.staff; S.points = r.points || 0;
  if (S.state === 'none' && store.get(JOIN_KEY)) S.join = await API.rpc('join_info', { p_code: store.get(JOIN_KEY) }).catch(() => null);
  if (S.state !== 'approved') return;
  if (S.tour === undefined) { let v = null; try { v = localStorage.getItem('tb_tour'); } catch (e) { v = 'done'; } S.tour = v === null ? 0 : null; }   // a first visit starts the launch guide; after that it waits on the Me page
  store.set(JOIN_KEY, null);
  const [base, teams, lists, settings, actions, signups, pts, posts, kits] = await Promise.all([
    API.rpc('my_base'), API.list('teams'), API.list('lists'), API.list('settings'),
    API.list('actions'), API.list('signups'), API.list('points'), API.list('posts'), API.list('share_kits')]);
  S.kits = kits.sort((a, b) => b.created_at.localeCompare(a.created_at));
  S.links = await API.rpc('my_links').catch(() => []);
  S.base = (base || []).sort((x, y) => x.created_at.localeCompare(y.created_at) || (x.last_name + ' ' + x.first_name).localeCompare(y.last_name + ' ' + y.first_name)); S.teams = teams.sort((a, b) => a.name.localeCompare(b.name));
  S.lists = lists.filter(l => l.active).sort((a, b) => a.ord - b.ord);
  S.settings = Object.fromEntries(settings.map(s => [s.key, s.value]));
  S.actions = actions.sort((a, b) => String(a.starts_at || '9').localeCompare(String(b.starts_at || '9')));
  S.signups = signups; S.pts = mine(pts).sort((a, b) => b.at.localeCompare(a.at));
  S.posts = mine(posts).sort((a, b) => b.at.localeCompare(a.at));
  S.allSignups = signups; S.signups = mine(signups);
}
/* run one change, then show the database's new truth */
async function run(fn, okMsg) {
  if (S.busy) return; S.busy = true;
  try { const r = await fn(); await refresh(); if (S.view && S.view.v === 'hub') await loadHub(); if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg); }
  catch (e) { toast(e.message || 'Something went wrong'); }
  finally { S.busy = false; render(); }
}

/* ---------- frame ---------- */
const TABS = [['home', 'Home', 'home'], ['base', 'My base', 'users'], ['share', 'Share', 'share'], ['actions', 'Actions', 'cal'], ['me', 'Me', 'me']];
function render() {
  const app = $('#app'), signedIn = S.state === 'approved';
  app.classList.toggle('wide', !!(S.view && S.view.v === 'hub'));
  $('#top').innerHTML = S.view
    ? `<button class="back" data-act="back">‹ Back</button>${signedIn ? '<button class="camp" id="tbhome" data-act="gohome" title="Go to Home" style="margin-left:auto">Base Run Go</button>' : '<span class="camp" style="margin-left:auto">Base Run Go</span>'}`
    : `${signedIn ? '<button class="logo" id="tbhome" data-act="gohome" title="Go to Home">Base Run Go</button>' : '<span class="logo">Base Run Go</span>'}<span class="camp" style="margin-left:auto">Karim Marshall · Ward 4</span>`;
  const nav = $('#nav'); nav.hidden = !signedIn || !!S.view;
  nav.innerHTML = TABS.map(([k, l, i]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${ic(i)}${l}</button>`).join('');
  const body = $('#body'), keep = body.scrollTop;
  body.innerHTML = page();
  body.scrollTop = S.keepScroll ? keep : 0; S.keepScroll = false;
  if (signedIn && !S.view && S.tab === 'share' && F('splat') && curKit() && curKit().images.length) kitFiles(curKit());
  paintTour(signedIn);
}
/* ---------- the launch guide: a guided walk that sends the supporter to each page and points at the button to press.
   A step moves on when the thing it asks for has been done. Progress is kept on the device; the guide is always on the Me page. ---------- */
const inView = v => !!(S.view && S.view.v === v), onTab = t => S.tab === t && !S.view;
const GUIDE = [
  { t: 'Welcome to Base Run Go', modal: 1, x: n => `Hi ${n}. You help Karim most by reaching the people you already know. This guide walks you through setting up: your contacts, your first text, your first post, and where to find what the campaign is asking for.<br><br>You can stop any time. The guide stays on the <b>Me</b> page, under <b>Launch guide</b>.` },
  { t: 'Open the Me page', x: () => 'Tap <b>Me</b> at the bottom of the screen.', sel: '#nav [data-tab=me]', done: () => onTab('me') },
  { t: 'Open Bulk contact upload', x: () => 'Tap <b>Bulk contact upload</b>. This is where the people in your phone come in.', sel: '#ms-bulk', done: () => inView('bulk') },
  { t: 'Choose your contacts file', x: () => 'Tap <b>Choose a file</b> and pick the contacts file from your phone. To make one: on an iPhone, open Contacts, hold <b>All Contacts</b> under Lists and tap Export. On Android, open Contacts, then Fix &amp; manage, then Export to file. No file handy? Skip this step and come back.', sel: '#bulkfile', up: 1, done: () => inView('bulk') && !!S.view.rows },
  { t: 'Tick your people and add them', x: () => 'Base Run Go has checked each name against the Ward 4 voter list. Tick the people you want, then tap <b>Add</b>. Anyone marked “possible” can be confirmed later from My base.', sel: '[data-act=bulkadd]', done: () => !inView('bulk') },
  { t: 'Open My base', x: () => 'Tap <b>My base</b>. Everyone you added is here, with who to reach out to next.', sel: '#nav [data-tab=base]', done: () => onTab('base') },
  { t: 'Send your first text', x: () => 'Tap <b>Text several people at once</b>, or tap one name to text just that person.', sel: '#bulkbtn', done: () => inView('send') || inView('person') },
  { t: 'Write it, pick people, press Start', x: () => 'The message is written for you and uses each person’s first name. Tick who gets it and press <b>Start</b>. Your phone opens Messages; you press Send. When you are finished here, tap <b>Next</b>.', next: 1 },
  { t: 'Open Share', x: () => 'Tap <b>Share</b>. This is for public posts to your followers and neighbors.', sel: '#nav [data-tab=share]', done: () => onTab('share') },
  { t: 'Pick where you are posting', x: () => 'Tap Instagram, Facebook or wherever you post.', sel: '.plats', done: () => onTab('share') && !!F('splat') },
  { t: 'Get your post ready', x: () => 'Choose a template, then tap the button to copy the text and save the pictures. Post it, paste the link to your post in step 3, and your points count. Tap <b>Next</b> to go on.', sel: '[data-act=kitgo]', next: 1 },
  { t: 'Open Actions', x: () => 'Tap <b>Actions</b>. Events and shifts you can join in person are here, and so is this week’s assignment.', sel: '#nav [data-tab=actions]', done: () => onTab('actions') },
  { t: 'You are set up', modal: 1, last: 1, x: () => 'Each week the campaign posts <b>one assignment</b> at the top of Actions: something to do from your phone, such as sharing a post about last week’s canvass or telling people about an event coming up. Sign up for anything under “The campaign is asking this week”.<br><br>This guide stays on the <b>Me</b> page, under <b>Launch guide</b>.' }
];
const guideSave = v => { try { localStorage.setItem('tb_tour', String(v)); } catch (e) {} };
function paintTour(signedIn) {
  document.querySelectorAll('.tourhl').forEach(x => x.classList.remove('tourhl'));
  let el = $('#tour'); if (!signedIn || S.tour == null) { if (el) el.remove(); return; }
  while (S.tour < GUIDE.length - 1 && GUIDE[S.tour].done && GUIDE[S.tour].done()) S.tour++;      // what the step asked for has been done
  const i = S.tour, g = GUIDE[i]; guideSave(i);
  if (!el) { el = document.createElement('div'); el.id = 'tour'; document.body.appendChild(el); }
  el.className = g.modal ? 'modal' : 'coach'; el.setAttribute('role', g.modal ? 'dialog' : 'status'); el.setAttribute('aria-label', 'Launch guide');
  let target = g.sel ? document.querySelector(g.sel) : null; if (target && g.up) target = target.closest('label,.btn') || target; if (target && target.offsetParent === null) target = null;   // on the page but not showing, such as the tabs while a sub-screen is open
  if (target) { target.classList.add('tourhl'); if (S.tourAt !== i) target.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  S.tourAt = i;
  const lost = g.sel && !target ? `<p class="note" id="tourlost" style="margin:6px 0 0">${S.view ? 'Tap ‹ Back at the top first.' : 'That button is not on this screen yet. You can skip this step.'}</p>` : '';
  el.innerHTML = `<div class="tourcard"><div class="tourtop"><span class="pill star">Launch guide · ${i + 1} of ${GUIDE.length}</span>${g.last ? '' : '<button class="btn quiet" data-act="tourend">Close</button>'}</div>
    <h3 id="tourh">${esc(g.t)}</h3><p id="tourp">${g.x(esc(myName()))}</p>${lost}
    <div class="acts">${g.modal && !g.last ? '<button class="btn" data-act="tournext">Start</button>' : g.last ? '<button class="btn" data-act="tourdone">Finish</button>' : `${g.next ? '<button class="btn" data-act="tournext">Next</button>' : '<button class="btn ghost small" data-act="tournext">Skip this step</button>'}`}</div></div>`;
}
function page() {
  if (S.state === 'loading') return `<p class="spin">Loading…</p>`;
  if (S.state === 'error') return `<div class="card"><h3>Base Run Go could not load</h3><p>${esc(S.err || '')}</p><div class="acts"><button class="btn" data-act="reload">Try again</button></div></div>`;
  if (S.state === 'out') return pSignIn();
  if (S.state === 'none') return pJoin();
  if (S.state === 'pending') return gate('You are on the list', `Thanks, ${esc(S.me.first_name)}. The campaign reviews each request by hand. You will get an email once it has been reviewed, and you can sign in here once you are approved.`);
  if (S.state === 'paused') return gate('Your access is paused', 'The campaign has paused your Base Run Go access. Reach out to the campaign if you think this is a mistake.');
  if (S.state === 'removed') return gate('Your access has ended', 'Your Base Run Go access is no longer active.');
  if (S.view) return ({ person: pPerson, add: pAdd, send: pSend, bulk: pBulk, hub: pHub })[S.view.v]();
  return ({ home: pHome, base: pBase, share: pShare, actions: pActions, me: pMe })[S.tab]();
}
const gate = (h, p) => `<div class="card"><h3>${h}</h3><p>${p}</p><div class="acts"><button class="btn ghost" data-act="reload">Check again</button><button class="btn quiet" data-act="signout">Sign out</button></div></div>`;

/* ---------- signed out ---------- */
function pSignIn() {
  return `<div class="card hero"><h3 style="font-size:18px">Base Run Go</h3><p>Reach the people you know in Ward 4 for Karim Marshall.</p></div>
  <div class="card"><h3>Sign in</h3><p>Enter your email and we will send you a private sign-in link. There is no password.</p>
  <label class="f">Email<input type="email" data-f="email" value="${esc(F('email'))}" autocomplete="email" placeholder="you@example.com"></label>
  <div class="acts"><button class="btn" data-act="signin">Email me a link</button></div>
  ${S.sentTo ? `<p id="sentnote" style="margin-top:10px"><b>Check your email.</b> A link is on its way to ${esc(S.sentTo)}. Open it on this device.</p>` : ''}
  <p class="note" style="margin-top:10px">Base Run Go is by invitation. The campaign approves each person.</p></div>`;
}
function pJoin() {
  const code = store.get(JOIN_KEY);
  if (!code) return gate('Base Run Go is by invitation', 'This email is not on the campaign\'s list yet. Ask the supporter who told you about Base Run Go for their personal link, or ask the campaign to add you.');
  const J = S.join;
  if (J && J.ok === false) return gate('This link is no longer active', 'Ask the supporter who sent it for their current personal link, or ask the campaign to add you.');
  const teams = (J && J.teams) || [], rules = (J && J.rules) || [];
  return `<div class="card" id="joincard"><h3>Ask to join Base Run Go</h3><p>${J && J.inviter ? esc(J.inviter) + ' invited you.' : 'A supporter invited you.'} The campaign reviews each request before anyone gets in, and emails you either way.</p>
  <div class="two2"><label class="f">First name<input type="text" data-f="jfirst" value="${esc(F('jfirst'))}" autocomplete="given-name"></label><label class="f">Last name<input type="text" data-f="jlast" value="${esc(F('jlast'))}" autocomplete="family-name"></label></div>
  <label class="f">Mobile number<input type="tel" data-f="jphone" value="${esc(F('jphone'))}" autocomplete="tel"></label>
  <label class="f">Street address where you are registered to vote<input type="text" data-f="jaddr" value="${esc(F('jaddr'))}" placeholder="For example, 410 Quincy St NW" autocomplete="street-address"></label>
  <p class="note">The campaign uses your name and address to confirm you are a registered DC voter. You do not have to live in Ward 4. Only campaign staff see your address.</p>
  <label class="f">Neighborhood team<select data-f="jteam"><option value="">I live outside Ward 4, or I am not sure</option>${teams.map(t => opt(t, t, F('jteam'))).join('')}</select></label>
  ${rules.length ? `<h3 style="margin-top:14px">The campaign's rules for supporters</h3><ol id="jrules" style="margin:6px 0 0 18px;padding:0">${rules.map(r => `<li style="margin-top:4px">${esc(r)}</li>`).join('')}</ol>` : ''}
  <label class="cb" style="margin-top:10px"><input type="checkbox" data-f="jagree" ${F('jagree') ? 'checked' : ''}> I agree to follow these rules</label>
  <div class="acts"><button class="btn" data-act="join">Ask to join</button><button class="btn quiet" data-act="signout">Sign out</button></div></div>`;
}

/* ---------- Home ---------- */
function nextStep() {
  const B = S.base, first = B.find(c => grpOf(c) === 'next'), ask = B.find(c => c.status === 'reached' && canMsg(c)),
    follow = B.find(c => grpOf(c) === 'wait');
  if (B.length < 5) return ['Add people you know in Ward 4. Aim for 5 to 10.', 'data-act="add"', 'Add someone'];
  if (first) return [`Reach out to ${nm(first)} for the first time`, `data-person="${first.id}"`, 'Open'];
  if (ask) return [`Ask ${nm(ask)} how they will rank Karim`, `data-person="${ask.id}"`, 'Open'];
  if (follow) return [`Follow up with ${nm(follow)}`, `data-person="${follow.id}"`, 'Open'];
  return ['You are caught up. Add a few more people you know.', 'data-act="add"', 'Add someone'];
}
function actionCard(a, cls) {
  const su = S.signups.find(s => s.action_id === a.id && s.status !== 'cancelled');
  return `<div class="acard ${cls || ''}" data-acard="${a.id}">${a.is_assignment ? '<span class="pill star">This week\'s assignment</span>' : `<span class="pill">${esc(ATYPES[a.kind] || '')}</span>`}
  <b>${esc(a.title)}</b><p>${a.starts_at ? esc(when(a.starts_at)) : 'Any time'}${a.area ? ' · ' + esc(a.area) : ''}</p>
  <div class="apts">${ptsB(a.points_rsvp)} sign up ${ptsB(a.points_attend, a.inperson)} ${a.inperson ? 'take part' : 'do it'}</div>
  <button class="btn small ${su ? 'ghost' : ''}" data-tab="actions">${su ? (su.status === 'attended' ? 'Done' : 'You are signed up') : 'See details'}</button></div>`;
}
function pHome() {
  const L = level(), [t, attr, lab] = nextStep(), B = S.base,
    open = S.actions.filter(a => a.published).sort((a, b) => (b.is_assignment ? 1 : 0) - (a.is_assignment ? 1 : 0));
  return `<div class="card hero"><div class="camp" style="color:#cfe6f5">Hi, ${esc(myName())}</div>
    <div class="big" id="mypoints">${S.points}<small>points</small></div>
    <p style="margin:4px 0 0">${esc(L.name)}${L.next ? ` · ${L.next[0] - S.points} to ${esc(L.next[1])}` : ''}</p><div class="meter"><i style="width:${L.pct}%"></i></div></div>
  <div class="pnext" id="pnext"><div><small>${ic('arrow')} Next step · one to one, from my base</small><b>${esc(t)}</b></div><button class="btn small" ${attr}>${lab}</button></div>
  ${open.length ? `<div class="carousel" id="acards">${open.map(a => actionCard(a, a.is_assignment ? 'asg' : '')).join('')}</div>` : ''}
  <div class="quickrow"><button data-act="add">${ic('plus')}Add someone</button><button data-act="send">${ic('chat')}Text several</button><button data-tab="share">${ic('share')}Share a post</button></div>
  <div class="tiles" id="path">
    <button class="tile" data-tab="base"><b>${B.length}</b><span>My base</span></button>
    <button class="tile" data-tab="base"><b>${B.filter(c => c.status !== 'new').length}</b><span>Talked with</span></button>
    <button class="tile" data-tab="base"><b>${B.filter(withK).length}</b><span>With Karim</span></button>
    <button class="tile" data-tab="base"><b>${B.filter(c => c.connected).length}</b><span>Connected</span></button>
  </div>`;
}

/* ---------- My base ---------- */
function facts(c) {
  if (c.match_state === 'matched') return `<span class="pill good">Registered in Ward 4</span> <span class="pill">${esc(c.neighborhood || '')}</span> <span class="pill">${c.usually_votes ? 'Usually votes' : 'Does not usually vote'}</span>`;
  if (c.match_state === 'several') return `<span class="pill good">Registered in Ward 4</span>`;
  if (c.match_state === 'not_found') return `<span class="pill mute">Not found on the Ward 4 voter list</span>`;
  return `<span class="pill mute">Not checked yet</span>`;
}
function rowState(c) {
  if (c.oth) return '<span class="pill mute">Existing connection</span>';
  if (c.interest === 'no') return '<span class="pill mute">Not interested</span>';
  if (c.hold) return '<span class="pill warn">Resting</span>';
  if (c.status === 'new' && sent(c)) return '<span class="pill warn">Waiting for a reply</span>';
  return `<span class="pill ${ST[c.status][1]}">${ST[c.status][0]}</span>`;
}
const ASKS = ['sign', 'host', 'vol', 'canvass', 'phone', 'give', 'door', 'call'];
const involved = () => { const L = (S.links || []).find(l => l.key === 'involved'); if (L) return L.url; const u = (cfg('campaign') || {}).involved; return u && S.me ? u + (u.includes('?') ? '&' : '?') + 'ref=' + encodeURIComponent(S.me.link_code) : ''; };
const asked = c => (c.wants || []).some(w => w !== 'undecided');
function baseList() {
  const q = S.q.trim().toLowerCase(), B = S.base.filter(c => (S.bf !== 'asked' || asked(c)) && (!q || full(c).toLowerCase().includes(q) || (c.preferred_name || '').toLowerCase().includes(q))),
    G = [['next', 'Reach out next', 'not contacted yet'], ['wait', 'Waiting to hear back', 'you reached out'], ['talk', 'Talked with', 'you have talked'], ['rest', 'Resting', 'no messages for now']];
  if (!S.base.length) return `<div class="card"><h3>Start with the people you know</h3><p>Add friends, family and neighbors who live in Ward 4. Base Run Go checks each one against Ward 4 voter registration.</p><div class="acts"><button class="btn" data-act="add">${ic('plus')} Add someone</button></div></div>`;
  if (!B.length && !q && S.bf === 'asked') return `<div class="card" id="noasks"><p>Nobody in your base has asked for anything yet. When someone wants a yard sign, to volunteer, to host or anything else, open them and tick it under “What they care about”.</p></div>`;
  if (!B.length) return `<div class="card" id="nomatch"><p>No one <b>in your base</b> matches “${esc(S.q.trim())}”. This box searches the people you have already added, not the voter list.</p><div class="acts"><button class="btn" data-act="addq">Look up “${esc(S.q.trim())}” in the Ward 4 voter list</button></div></div>`;
  return G.map(([k, label, sub]) => {
    const L = B.filter(c => grpOf(c) === k); if (!L.length) return '';
    const shut = !!S.fold[k] && !q;
    return `<button class="bgrp" id="g-${k}" data-fold="${k}"><b>${label}</b><span>${L.length} · ${sub}</span><span style="margin-left:auto">${shut ? '▸' : '▾'}</span></button>
    ${shut ? '' : `<div class="list">${L.map(c => `<button class="row${k === 'rest' ? ' off' : ''}" data-person="${c.id}"><div><div class="nm">${esc(full(c))}</div><div class="ad">${esc(c.neighborhood || (c.registered === false ? 'Not found yet · tap to check' : ''))}</div></div><div class="rt">${rowState(c)}</div></button>`).join('')}</div>`}`;
  }).join('');
}
function pBase() {
  const B = S.base;
  return `<div class="bhead"><h2>My base</h2><span class="cnt" id="bcnt">${B.length} people · ${B.filter(c => c.status !== 'new').length} talked with</span><button class="btn small ghost" data-act="add">${ic('plus')} Add</button></div>
  <input type="search" id="pq" placeholder="Search the people in my base" value="${esc(S.q)}">
  ${S.base.length ? `<div class="chips" id="bfilter" style="margin-top:8px"><button class="chip${S.bf === 'asked' ? '' : ' on'}" data-bf="">Everyone</button><button class="chip${S.bf === 'asked' ? ' on' : ''}" data-bf="asked">Asked for something${S.base.filter(asked).length ? ' · ' + S.base.filter(asked).length : ''}</button></div>` : ''}
  ${B.some(canMsg) ? `<button class="msec go" id="bulkbtn" data-act="send"><i class="badge">${ic('chat')}</i><span><b>Text several people at once</b><small>One message, each with their own name</small></span><em aria-hidden="true">›</em></button>` : ''}
  <p class="note bhint" id="bhint" style="margin:0">Tap a name to message one person.</p>
  ${B.some(c => c.match_state === 'not_found') ? `<button class="msec" id="tocheck" data-person="${B.find(c => c.match_state === 'not_found').id}"><span><b>${B.filter(c => c.match_state === 'not_found').length} not found on the voter list yet</b><small>Their registration may be under a legal name. Tap to check one.</small></span></button>` : ''}
  <div id="blist" style="display:flex;flex-direction:column;gap:10px">${baseList()}</div>`;
}

/* ---------- one person ---------- */
function nextKind(c) { return c.status !== 'new' ? 'event' : sent(c) ? 'followup' : 'hello'; }
function pPerson() {
  const c = byId(S.view.id); if (!c) { S.view = null; return pBase(); }
  const V = S.view, kind = nextKind(c), msg = V.msg ?? fill(script(kind), c), sec = V.open || 'went', survey = cfg('survey') || [];
  const head = `<div class="card"><h2 style="margin:0 0 6px">${esc(full(c))}</h2><div>${facts(c)}</div>
    <div style="margin-top:6px">${rowState(c)}${c.connected ? ' <span class="pill star">Connected</span>' : ''}</div>
    ${c.match_state === 'several' ? `<p style="margin:8px 0 0">More than one Ward 4 voter has this name.</p><div class="acts"><button class="btn small" data-act="fixmatch">Find the right ${esc(nm(c))}</button></div>` : ''}
    ${(c.match_state === 'not_found' || c.match_state === 'none') && c.last_name ? `<div id="notfound"><p style="margin:8px 0 0">If ${esc(nm(c))} is registered in Ward 4, the registration may be under a full legal first name or a different last name.</p><div class="acts"><button class="btn small" data-act="fixmatch">Find ${esc(nm(c))} in the voter list</button></div></div>` : ''}</div>`;
  let send;
  if (c.oth) send = `<div class="card" id="othc"><h3>Existing connection</h3><p>${esc(nm(c))} is already in touch with another Base Run Go supporter, who reached out first. So no one is contacted twice, ${esc(nm(c))} stays with them for now. ${esc(nm(c))} becomes active on your list if that supporter pauses, stops, or gets no reply.</p></div>`;
  else if (c.interest === 'no') send = `<div class="card"><h3>Not interested</h3><p>You marked ${esc(nm(c))} as not interested, so Base Run Go will not suggest messages. You can change this below under “After you talk”.</p></div>`;
  else if (c.hold) send = `<div class="card" id="holdc"><h3>Resting</h3><p>${esc(nm(c))} has heard from you ${c.tries} times without a reply. That is enough for now, so messages from the app are paused.</p><p>If you talk in real life, tick below and ${esc(nm(c))} becomes active again.</p><div class="acts"><button class="btn" data-reply="person">I talked with ${esc(nm(c))} in person</button><button class="btn ghost" data-reply="call">We talked by phone</button></div></div>`;
  else send = `<div class="card" id="sendc"><h3>${ic('chat')} What to send next</h3>
    <textarea data-msg>${esc(msg)}</textarea>
    ${V.asked ? `<p style="margin-top:8px" id="askedq"><b>${V.asked === 'call' ? 'Did you call?' : 'Did you send it?'}</b></p><div class="acts"><button class="btn" data-sent="${V.asked}">${V.asked === 'call' ? 'Yes, I called' : 'Yes, I sent it'} ${ptsB(pt('msg'))}</button><button class="btn quiet" data-act="notsent">Not yet</button></div>`
      : `<div class="acts">${c.phone ? `<a class="btn" id="smsbtn" href="${esc(smsOne(c.phone, msg))}" data-asked="text">Open in Messages</a>` : `<button class="btn" data-act="copymsg" data-asked="text">Copy the message</button>`}
      <button class="btn ghost" data-asked="call">I called instead</button><button class="btn ghost" data-reply="person">We talked in person</button></div>
      ${c.phone ? '' : `<p class="note" style="margin-top:6px">No mobile number saved for ${esc(nm(c))}. Add one under “About”.</p>`}`}</div>`;
  const log = c.log || [];
  const rec = `<div class="card" id="olog"><h3>${ic('list')} Outreach record</h3>${log.length ? log.map(o => `<div class="logrow"><span>${o.offline ? 'Talked' : 'Reached out'} · ${VIA[o.channel] || o.channel}${o.bulk ? ' (to several)' : ''}<br><small class="note">${esc(day(o.at))}</small></span>${o.replied_at ? '<span class="pill good" style="flex:none">Replied</span>' : '<span class="pill" style="flex:none">No reply yet</span>'}</div>`).join('') : '<p>Nothing yet.</p>'}
    ${!c.oth && log.some(o => !o.offline && !o.replied_at) && !c.hold ? `<div class="acts"><button class="btn ghost small" data-reply="text">${esc(nm(c))} replied ${ptsB(pt('reach'))}</button></div>` : ''}</div>`;
  const chip = (attr, v, l, on) => `<button class="chip${on ? ' on' : ''}" ${attr}="${esc(v)}">${esc(l)}</button>`;
  const went = `<p class="note" style="margin:0">Fill this in after ${esc(nm(c))} answers.</p>
    <label class="f">How will ${esc(nm(c))} rank Karim?</label><div class="chips">${chip('data-rank', 'first', 'First ' + '+' + pt('first'), c.status === 'first')}${chip('data-rank', 'second', 'Second +' + pt('second'), c.status === 'second')}${chip('data-rank', 'none', 'Neither yet', c.status === 'reached')}</div>
    <label class="f">How interested are they?</label><div class="chips">${INT.map(([v, l]) => chip('data-int', v, l, c.interest === v)).join('')}</div>
    ${survey.map(q => `<label class="f">${esc(q.q)}</label><div class="chips">${q.opts.map(o => `<button class="chip${(c.survey || {})[q.k] === o ? ' on' : ''}" data-sv="${esc(q.k)}" data-val="${esc(o)}">${esc(o)}</button>`).join('')}</div>`).join('')}`;
  const want = `<label class="f">What matters most to ${esc(nm(c))}?</label><div class="chips">${list('issue').map(i => chip('data-issue', i.value, i.value, c.issues.includes(i.value))).join('')}</div>
    <label class="f">What would they like?</label><div class="chips">${list('want').map(i => chip('data-want', i.value, i.label || i.value, c.wants.includes(i.value))).join('')}</div>
    ${involved() && c.wants.some(w => w !== 'undecided') ? `<div id="invbox" style="margin-top:12px"><label class="f">Send ${esc(nm(c))} your Get involved link</label><div class="msgbox" id="invlink">${esc(involved())}</div>
      <div class="acts"><button class="btn small" data-act="copyinv">Copy my link</button></div>
      <p class="note">It is the campaign's Get involved page with your code on it, so the campaign knows ${esc(nm(c))} came through you. Let them fill in their own phone number or address there; do not take it down for them.${c.wants.some(w => ASKS.includes(w)) ? ' The campaign has also been told, and follows up within 2 days.' : ''}</p></div>` : ''}`;
  const about = `<label class="f">How you know them<select data-upd="how"><option value="">Pick one</option>${list('how').map(i => opt(i.value, i.value, c.how)).join('')}</select></label>
    <label class="f">Group<select data-upd="grp"><option value="">None</option>${list('group').map(i => opt(i.value, i.value, c.grp)).join('')}</select></label>
    <label class="f">What they like to be called<input type="text" data-updt="preferred_name" value="${esc(c.preferred_name || '')}"></label>
    <label class="f">Mobile number<input type="tel" data-updt="phone" value="${esc(fmtPhone(c.phone))}"></label>
    <label class="f">Email<input type="email" data-updt="email" value="${esc(c.email || '')}"></label>
    ${c.email ? `<label class="cb"><input type="checkbox" data-news ${c.newsletter_ok ? 'checked' : ''}> ${esc(nm(c))} is fine getting the campaign newsletter</label>` : ''}
    ${c.source === 'online' ? `<p class="note">Added from ${esc((PLAT.find(p => p[0] === c.platform) || [])[1] || 'social media')}, with their permission.</p>` : ''}
    <div class="acts"><button class="btn quiet" style="color:var(--crit)" data-act="remove">Remove from my base</button></div>`;
  const pet = c.match_state === 'matched' ? `<label class="cb" id="petbox" style="margin-top:12px"><input type="checkbox" data-pet ${c.signed_petition ? 'checked' : ''}> ${esc(nm(c))} signed the petition to put Karim on the ballot</label>` : '';
  const secs = [['went', 'After you talk', 'Ranking, interest, petition, the campaign\'s questions', went + pet], ['want', 'What they care about', 'Issues and what they would like', want], ['about', 'About', 'How you know them, number, email', about]];
  return head + send + rec + secs.map(([k, b, s, html]) => `<button class="msec${sec === k ? ' on' : ''}" id="ps-${k}" data-psec="${k}"><span><b>${b}</b><small>${s}</small></span></button>${sec === k ? `<div class="card" id="pc-${k}">${html}</div>` : ''}`).join('');
}

/* ---------- add someone ---------- */
function pAdd() {
  const online = F('asrc') === 'online', fix = S.view.fix && byId(S.view.fix);
  if (fix) return `<h2>Find ${esc(full(fix))} in the voter list</h2><div class="card" id="fixcard">
    <p>${fix.match_state === 'several' ? 'More than one Ward 4 voter has this name. Pick the right one.' : `Your contact is saved as “${esc(full(fix))}”. Registrations use full legal names, so try the legal first name or another last name.`}</p>
    <div class="two2"><label class="f">First name<input type="text" data-f="afirst" value="${esc(F('afirst'))}"></label><label class="f">Last name<input type="text" data-f="alast" value="${esc(F('alast'))}"></label></div>
    ${lookBox()}
    <div class="acts"><button class="btn" data-act="fixsave" ${F('aref') ? '' : 'disabled'}>This is the one</button><button class="btn quiet" data-act="back">Cancel</button></div>
    <p class="note" style="margin-top:8px">Your contact keeps the number and details you saved. “${esc(fix.first_name)}” stays as what you call them.</p></div>`;
  return `<h2>Add someone</h2><div class="chips"><button class="chip${online ? '' : ' on'}" data-setf="asrc" data-val="">Someone I know</button><button class="chip${online ? ' on' : ''}" data-setf="asrc" data-val="online">Someone who responded online</button></div>
  <div class="card">
  <div class="two2"><label class="f">First name<input type="text" data-f="afirst" value="${esc(F('afirst'))}"></label><label class="f">Last name<input type="text" data-f="alast" value="${esc(F('alast'))}"></label></div>
  ${online ? '' : lookBox()}
  <label class="f">Mobile number<input type="tel" data-f="aphone" value="${esc(F('aphone'))}"></label>
  <label class="f">Email (optional)<input type="email" data-f="aemail" value="${esc(F('aemail'))}"></label>
  ${online ? `<label class="f">Where did they respond?<select data-f="aplat">${PLAT.map(p => opt(p[0], p[1], F('aplat') || 'ig')).join('')}</select></label>
    <label class="f">What did they do?<select data-f="adid">${DID.map(d => opt(d[0], d[1], F('adid') || 'react')).join('')}</select></label>
    <label class="cb"><input type="checkbox" data-f="aperm" ${F('aperm') ? 'checked' : ''}> They said yes to being added to my list</label>`
      : `<label class="f">How you know them<select data-f="ahow"><option value="">Pick one</option>${list('how').map(i => opt(i.value, i.value, F('ahow'))).join('')}</select></label>
    <label class="f">Group (optional)<select data-f="agrp"><option value="">None</option>${list('group').map(i => opt(i.value, i.value, F('agrp'))).join('')}</select></label>`}
  <label class="cb"><input type="checkbox" data-f="anonews" ${F('anonews') ? 'checked' : ''}> They do not want the campaign newsletter (an email given counts as a yes otherwise)</label>
  <div class="acts"><button class="btn" data-act="addone">Add to my base</button><button class="btn quiet" data-act="back">Cancel</button></div>
  <p class="note" style="margin-top:8px">The lookup confirms whether someone with that name is registered in Ward 4 and names their neighborhood. If two voters share a name, it asks which street, never a house number.</p></div>
  <button class="msec" data-act="bulk"><span><b>Add many at once</b><small>Upload a contacts file from your phone</small></span></button>`;
}

function lookBox() {
  const L = S.look || {}, m = L.sel, fix = S.view && S.view.fix;
  let out = `<div class="acts" style="margin-top:10px"><button class="btn ghost" data-act="lookup">${ic('check')} Look up in the Ward 4 voter list</button></div>`;
  if (L.busy) out += `<p class="note" id="lookres">Checking…</p>`;
  else if (L.err) out += `<p class="err" id="lookres">${esc(L.err)}</p>`;
  else if (L.done) out += `<p id="picked" style="margin-top:8px"><b>${esc(vname(m))}</b><br><span class="pill good">Registered in Ward 4</span> <span class="pill">${esc(m.neighborhood || '')}</span>${F('aref') ? '' : '<br><span class="note">You were not sure which one. They are added as registered, and campaign staff will confirm the record.</span>'}</p>`;
  else if (L.step === 'streets') out += `<p id="lookres" style="margin:8px 0 4px">More than one ${esc(vname(m))} is registered in ${esc(m.neighborhood || 'Ward 4')}. <b>Which street does ${esc(m.first)} live on?</b></p>
    <div class="list" id="streetlist">${L.streets.map((x, i) => `<button class="row" data-street="${i}"><div><div class="nm">${esc(x.street)}</div></div><div class="rt"><span class="pill blue">Choose</span></div></button>`).join('')}</div>
    <div class="acts"><button class="btn quiet" data-act="nostreet">I am not sure of the street</button></div>`;
  else if (L.step === 'homes') out += `<p id="lookres" style="margin:8px 0 4px"><b>Who else is registered at ${esc(m.first)}’s home?</b> First names and last initials only.</p>
    <div class="list" id="homelist">${L.people.map((x, i) => `<button class="row" data-home="${i}"><div><div class="nm">${esc(others(x.with))}</div><div class="ad">${esc(x.street)}</div></div><div class="rt"><span class="pill blue">Choose</span></div></button>`).join('')}</div>
    <div class="acts"><button class="btn quiet" data-act="cantell">I still cannot tell</button></div>`;
  else if (L.res && L.res.suggest && !L.res.matches.length) out += `<p class="note" id="lookres" style="margin-top:8px">No close match came up on its own. Type the legal first name, or the last name on their registration, and press Look up.</p>`;
  else if (L.res && !L.res.matches.length) out += `<div id="lookres" style="margin-top:8px"><p style="margin:0 0 4px"><b>No one is registered in Ward 4 under that name.</b></p><p class="note" style="margin:0">That can mean a different spelling, a nickname (try the legal first name, or just its first two letters), a different last name on their registration, or that they are registered outside Ward 4.${fix ? '' : ' You can still add them to your base.'}</p></div>`;
  else if (L.res) out += `<p class="note" id="lookres" style="margin:8px 0 4px">${L.res.suggest ? 'These Ward 4 voters could be the same person. ' : L.res.loose ? 'No exact match. These Ward 4 voters have that last name and a similar first name. ' : ''}Tap the right person.${L.res.more ? ' Only the first 10 are shown; type more of the first name to narrow it.' : ''}</p><div class="list" id="looklist">${L.res.matches.map((x, i) => `<button class="row" data-pick="${i}"><div><div class="nm">${esc(vname(x))}</div><div class="ad">Registered in Ward 4 · ${esc(x.neighborhood || '')}${x.n > 1 ? ` · ${x.n} voters with this name there` : ''}</div></div><div class="rt"><span class="pill blue">Choose</span></div></button>`).join('')}</div>`;
  return out;
}
/* the steps after a name is chosen: street, then household, each only if still tied */
function lookStep(fn, args, then) {
  const L = S.look; S.look = Object.assign({}, L, { busy: true }); S.keepScroll = true; render();
  API.rpc(fn, args).then(r => { S.look = Object.assign({}, L, { busy: false }); then(r); }, e => { S.look = { err: e.message }; })
    .then(() => { if (S.view && S.view.v === 'add') { S.keepScroll = true; render(); } });
}
const lookArgs = m => ({ p_first: m.first, p_last: m.last, p_mi: m.mi || '', p_suffix: m.suffix || '', p_neighborhood: m.neighborhood });
function lookDone(m, ref) { S.form.afirst = m.first; S.form.alast = m.last; S.form.ahood = m.neighborhood; if (ref) S.form.aref = ref; else delete S.form.aref; S.look = { done: true, sel: m }; }
function lookHomes(m, street) {
  lookStep('find_voter_households', Object.assign(lookArgs(m), { p_street: street }), r => { if (!r.people.length) lookDone(m, null); else Object.assign(S.look, { step: 'homes', people: r.people }); });
}

/* ---------- bulk contact upload ---------- */
function pBulk() {
  const V = S.view, rows = V.rows;
  if (!rows) return `<h2>Bulk contact upload</h2><div class="card"><p>Pick a contacts file (.vcf) or a spreadsheet saved as .csv. The file is opened on this device.</p>
    <div class="acts"><label class="btn">Choose a file<input type="file" id="bulkfile" accept=".vcf,.csv,text/vcard,text/x-vcard,text/csv" hidden></label></div>
    ${V.err ? `<p class="err">${esc(V.err)}</p>` : ''}
    <details class="dd" style="margin-top:10px"><summary>How do I get my contacts file?</summary><div class="in"><p style="margin-top:8px"><b>iPhone:</b> Contacts → Lists → press and hold a list → Export.</p><p><b>Android:</b> Contacts → Organize → Export to file.</p><p class="note">Menu names vary a little by phone.</p></div></details>
    <p class="note" style="margin-top:8px">Only first and last names are sent to check Ward 4 registration, and no one is saved at that step. Street addresses in the file are never read. You then pick who to add; only those people, with their number and email, are saved to your base.</p></div>`;
  const reg = rows.filter(r => r.res && r.res.registered), may = rows.filter(r => r.res && r.res.maybe), n = rows.filter(r => r.on).length;
  return `<h2>Bulk contact upload</h2><p class="sub">${rows.length} people in the file · ${reg.length} registered in Ward 4${may.length ? ` · ${may.length} possible` : ''}. Tick who to add.</p>
  ${may.length ? `<p class="note" id="maynote" style="margin:0">“Possible match” means the voter list has a similar name, like Matthew for Matt. Add them, then open the person and confirm.</p>` : ''}
  <div class="acts" style="margin:0"><button class="btn small ghost" data-act="bulkall">Tick Ward 4 voters and possible matches</button><button class="btn small ghost" data-act="bulknone">Untick all</button></div>
  <div class="list" id="bulklist">${rows.map((r, i) => `<label class="row" style="cursor:pointer"><input type="checkbox" data-bulk="${i}" ${r.on ? 'checked' : ''} style="width:18px;height:18px;flex:none"><div><div class="nm">${esc(r.first + ' ' + r.last)}</div><div class="ad">${r.res && r.res.registered ? 'Registered in Ward 4' + (r.res.neighborhood ? ' · ' + esc(r.res.neighborhood) : '') : r.res && r.res.maybe ? 'Possible match on the Ward 4 list' : 'Not found on the Ward 4 list'}</div></div></label>`).join('')}</div>
  <div class="acts"><button class="btn" data-act="bulkadd" ${n ? '' : 'disabled'}>Add ${n} ${n === 1 ? 'person' : 'people'}</button><button class="btn quiet" data-act="back">Cancel</button></div>`;
}
function readContacts(text, name) {
  let out = [];
  if (/BEGIN:VCARD/i.test(text)) out = parseVCards(text).map(c => {
    const parts = c.name.trim().split(/\s+/);
    return { first: (c.giv || parts[0] || '').trim().split(/\s+/)[0], last: (c.fam || (parts.length > 1 ? parts[parts.length - 1] : '')).trim(), phone: c.phone, email: c.email };
  });
  else {
    const rows = parseDelimited(text); if (!rows.length) return [];
    const h = rows[0].map(x => x.trim().toLowerCase()), col = re => h.findIndex(x => re.test(x));
    const fi = col(/^(first|given)/), li = col(/^(last|family|sur)/), ni = col(/^(name|full)/), pi = col(/phone|mobile|cell/), ei = col(/e-?mail/);
    if (fi < 0 && ni < 0) return [];
    out = rows.slice(1).map(r => {
      const parts = (ni >= 0 ? r[ni] || '' : '').trim().split(/\s+/);
      return { first: (fi >= 0 ? r[fi] : parts[0]) || '', last: (li >= 0 ? r[li] : parts.length > 1 ? parts[parts.length - 1] : '') || '', phone: pi >= 0 ? r[pi] : '', email: ei >= 0 ? r[ei] : '' };
    });
  }
  return out.map(r => ({ first: String(r.first || '').trim(), last: String(r.last || '').trim(), phone: String(r.phone || '').trim(), email: String(r.email || '').trim() })).filter(r => r.first && r.last).slice(0, 500);
}

/* ---------- text several people ---------- */
const sendPool = () => S.base.filter(canMsg);
function sendShown(V) {
  return sendPool().filter(c => (!V.fh || c.neighborhood === V.fh) && (!V.fhow || c.how === V.fhow) && (!V.fgrp || c.grp === V.fgrp) && (!V.fst || grpOf(c) === V.fst));
}
const sendPicked = V => sendPool().filter(c => V.sel[c.id] && c.phone);
function pSend() {
  const V = S.view, pool = sendPool(), off = S.base.filter(c => !canMsg(c));
  if (V.queue) {
    const id = V.queue[V.at], c = byId(id), nx = byId(V.queue[V.at + 1]);
    if (!c) return `<h2>All done</h2><div class="card" id="queue"><p>You went through everyone you picked. ${V.sent || 0} ${V.sent === 1 ? 'text' : 'texts'} recorded.</p><div class="acts"><button class="btn" data-act="back">Back to my base</button></div></div>`;
    const body = fill(V.text, c);
    return `<h2>Text ${V.at + 1} of ${V.queue.length}</h2><div class="card" id="queue"><h3>${esc(full(c))}</h3><div class="msgbox">${esc(body)}</div>
      <div class="acts"><a class="btn" id="qopen" href="${esc(smsOne(c.phone, body))}">Open in Messages</a>
      ${nx ? `<a class="btn ghost" id="qnextgo" data-act="qnextopen" href="${esc(smsOne(nx.phone, fill(V.text, nx)))}">Sent · open ${esc(nm(nx))}’s ${ptsB(pt('msg'))}</a>` : `<button class="btn ghost" data-act="qnext">Sent · finish ${ptsB(pt('msg'))}</button>`}
      <button class="btn quiet" data-act="qskip">Skip</button></div>
      <p class="note" style="margin-top:6px">Each person gets their own text with their own name, and nobody sees who else you wrote to. Your phone sends each one itself, so you press Send once per person in Messages.</p></div>`;
  }
  if (V.groupSent) return `<h2>Group message</h2><div class="card" id="queue"><p><b>Did you send it?</b></p><div class="acts"><button class="btn" data-act="gsent">Yes, I sent it</button><button class="btn quiet" data-act="gnot">Not yet</button></div></div>`;
  const mode = V.mode || 'each', sel = V.sel, text = V.text ?? script(mode === 'group' ? 'group' : 'hello'), shown = sendShown(V), picked = sendPicked(V), n = picked.length;
  const hoods = [...new Set(pool.map(c => c.neighborhood).filter(Boolean))].sort(), hows = list('how').filter(l => pool.some(c => c.how === l.value)), grps = list('group').filter(l => pool.some(c => c.grp === l.value));
  const sf = (k, label, opts) => `<label class="f">${label}<select data-sf="${k}"><option value="">Everyone</option>${opts.map(o => opt(o[0], o[1], V[k])).join('')}</select></label>`;
  const filtered = V.fh || V.fhow || V.fgrp || V.fst;
  return `<h2>Message several people</h2>
  <div class="chips" id="sendmode"><button class="chip${mode === 'each' ? ' on' : ''}" data-mode="each">Separate texts, each with their name</button><button class="chip${mode === 'group' ? ' on' : ''}" data-mode="group">One group message</button></div>
  <p class="note" style="margin:0">${mode === 'each' ? 'Like a mail merge: one message, and each person gets their own text with their first name. Base Run Go lines them up; your phone sends them one at a time.' : 'Everyone is in one thread and can see each other. Use this only for people who know each other.'}</p>
  <div class="card"><h3>Message</h3><textarea data-stext>${esc(text)}</textarea><p class="note" style="margin-top:4px">${mode === 'each' ? '{first} becomes each person’s first name, or what you call them.' : ''}</p></div>
  <div class="card" id="sendwho"><h3>Who gets it</h3>
    <div class="two2">${sf('fh', 'Neighborhood', hoods.map(h => [h, h]))}${sf('fst', 'Where things stand', [['next', 'Not contacted yet'], ['wait', 'Waiting to hear back'], ['talk', 'Talked with']])}</div>
    <div class="two2">${sf('fhow', 'How you know them', hows.map(l => [l.value, l.value]))}${sf('fgrp', 'Group', grps.map(l => [l.value, l.value]))}</div>
    <div class="acts"><button class="btn small ghost" data-act="selshown">Tick all ${shown.filter(c => c.phone).length} shown</button><button class="btn small quiet" data-act="selnone">Untick everyone</button></div>
    <p class="note" id="selcount" style="margin:6px 0 0"><b>${n} ticked</b>${filtered ? ` · showing ${shown.length} of ${pool.length}` : ''}</p>
    <details class="dd" id="tagbox" style="margin-top:8px"><summary>Label the ticked people</summary><div class="in"><p class="note" style="margin-top:8px">Labels let you filter next time. Pick from the campaign’s lists.</p>
      <div class="two2"><label class="f">How you know them<select data-f="thow"><option value="">Leave as is</option>${list('how').map(l => opt(l.value, l.value, F('thow'))).join('')}</select></label><label class="f">Group<select data-f="tgrp"><option value="">Leave as is</option>${list('group').map(l => opt(l.value, l.value, F('tgrp'))).join('')}</select></label></div>
      <div class="acts"><button class="btn small" data-act="tagsel">Label ${n} ${n === 1 ? 'person' : 'people'}</button></div></div></details></div>
  <div class="list" id="sendlist">${shown.map(c => `<label class="row" style="cursor:pointer${c.phone ? '' : ';opacity:.55'}"><input type="checkbox" data-sel="${c.id}" ${sel[c.id] && c.phone ? 'checked' : ''} ${c.phone ? '' : 'disabled'} style="width:18px;height:18px;flex:none"><div><div class="nm">${esc(full(c))}</div><div class="ad">${c.phone ? esc([c.neighborhood, c.grp || c.how, rowText(c)].filter(Boolean).join(' · ')) : 'No mobile number saved'}</div></div></label>`).join('') || '<p class="note" style="padding:10px 12px;margin:0">No one matches these filters.</p>'}</div>
  ${off.length && !filtered ? `<p class="note" id="offnote" style="margin:0">${off.length} not shown: resting, not interested, or already with another supporter.</p>` : ''}
  <div class="acts">${mode === 'each' ? `<button class="btn" data-act="qstart" ${n ? '' : 'disabled'}>Start: ${n} ${n === 1 ? 'text' : 'texts'}</button>`
      : `<a class="btn" id="groupbtn" href="${n ? esc(smsGroup(picked.map(c => c.phone), fill(text, null))) : '#'}" data-act="gopen" ${n > 1 ? '' : 'aria-disabled="true" style="opacity:.5;pointer-events:none"'}>Open group message to ${n}</a>`}<button class="btn quiet" data-act="back">Cancel</button></div>`;
}
const rowText = c => c.status === 'new' ? (sent(c) ? 'Waiting for a reply' : 'Not reached yet') : ST[c.status][0];

/* ---------- Share ---------- */
const PLINK = {
  ig: ['Open Instagram', 'https://www.instagram.com/'], fb: ['Open Facebook', 'https://www.facebook.com/'], nd: ['Open Nextdoor', 'https://nextdoor.com/news_feed/'],
  x: ['Open X with the text', t => 'https://x.com/intent/post?text=' + encodeURIComponent(t)], bsky: ['Open Bluesky with the text', t => 'https://bsky.app/intent/compose?text=' + encodeURIComponent(t)]
};
const LIMIT = { x: 280, bsky: 300 };
const liveKits = () => S.kits.filter(k => k.active);
const curKit = () => liveKits().find(k => k.id === S.form.skit) || liveKits()[0] || null;
/* the kit's pictures, fetched once and kept ready so one tap can hand them to the phone */
function kitFiles(kit) {
  const K = S.kitFiles;
  if (!K[kit.id]) K[kit.id] = { ready: null, job: Promise.all(kit.images.map(async (path, i) => {
    const r = await fetch(API.fileUrl(path)); if (!r.ok) throw new Error('a picture did not download');
    const b = await r.blob(); return new File([b], 'touchbase-' + (i + 1) + '.' + (path.split('.').pop() || 'jpg'), { type: b.type || 'image/jpeg' });
  })).then(f => (K[kit.id].ready = f)) };
  K[kit.id].job.catch(() => { delete K[kit.id]; });
  return K[kit.id];
}
function saveFiles(files) { files.forEach(f => { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); }); }
function pShare() {
  const p = F('splat'), P = PLAT.find(x => x[0] === p), boards = cfg('boards') || [], kits = liveKits(), kit = curKit(),
    text = kit ? kit.body : script('post'), imgs = kit ? kit.images : [], link = PLINK[p];
  const kitc = (S.links || []).length ? `<div class="card" id="toolkit"><h3>My toolkit</h3><p>Campaign links with your own code on them. When someone taps one, the campaign knows they came through you.</p>
    ${S.links.map(l => `<div class="linkrow" data-link="${esc(l.key)}"><span><b>${esc(l.label)}</b><small class="lurl">${esc(l.url)}</small><small>${l.track ? (l.taps ? `${l.taps} ${l.taps === 1 ? 'tap' : 'taps'} so far` : 'No taps yet') + ` · +${pt('tap')} the first tap each day` : 'Donations through this link are credited to you in the campaign’s records'}</small></span><button class="btn small" data-act="copylink" data-key="${esc(l.key)}">Copy</button></div>`).join('')}</div>` : '';
  return `<h2>Share</h2><p class="sub">Public posts to your followers, friends and neighbors. One-to-one messages live in My base.</p>${kitc}
  <div class="card"><h3>1. Where are you posting?</h3><div class="chips plats">${PLAT.map(x => `<button class="chip${p === x[0] ? ' on' : ''}" data-setf="splat" data-val="${x[0]}">${ic(x[2])} ${x[1]}</button>`).join('')}</div>
  ${p === 'board' ? `<p class="note" style="margin-top:8px" id="wherenote">Boards that count: ${boards.map(esc).join(', ')}. The post must have a public link.</p>` : ''}</div>
  ${P ? `<div class="card" id="kitcard"><h3>2. Get your post ready</h3>
    ${kits.length > 1 ? `<p class="lbl">Pick a template</p><div class="list tpick" id="kitpick">${kits.map(k => { const on = kit && kit.id === k.id, over = LIMIT[p] && k.body.length > LIMIT[p];
      return `<button class="row${on ? ' on' : ''}" data-setf="skit" data-val="${k.id}" aria-pressed="${on}"><i class="radio" aria-hidden="true"></i><div class="tx"><div class="nm">${esc(k.title)}</div><div class="ad">${esc(k.body)}</div></div><div class="rt"><span class="pill ${k.images.length ? 'blue' : 'mute'}">${k.images.length ? k.images.length + (k.images.length === 1 ? ' picture' : ' pictures') : 'Text only'}</span>${over ? `<span class="pill warn">Too long for ${esc(P[1])}</span>` : ''}</div></button>`; }).join('')}</div>
    <p class="lbl" style="margin-top:10px">Your post${kit ? ': ' + esc(kit.title) : ''}</p>` : ''}
    <div class="msgbox" id="posttext">${esc(text)}</div>
    ${LIMIT[p] && text.length > LIMIT[p] ? `<p class="note" id="toolong" style="margin-top:4px">This is ${text.length} characters. ${esc(P[1])} allows ${LIMIT[p]}, so pick a shorter template or trim it after you paste.</p>` : ''}
    ${imgs.length ? `<div class="thumbs" id="kitimgs">${imgs.map(i => `<img src="${esc(API.fileUrl(i))}" alt="Picture to post">`).join('')}</div>` : ''}
    <div class="acts"><button class="btn" data-act="kitgo">${imgs.length ? `Copy the text and save the ${imgs.length === 1 ? 'picture' : imgs.length + ' pictures'}` : 'Copy the text'}</button>
    ${link ? `<a class="btn ghost" id="openplat" target="_blank" rel="noopener" href="${esc(typeof link[1] === 'function' ? link[1](text) : link[1])}">${link[0]}</a>` : ''}</div>
    <p class="note" style="margin-top:6px">${imgs.length ? `One tap copies the text and hands you the pictures to save. Then open ${esc(P[1])}, start a post, add the pictures from your photos and paste the text.` : `One tap copies the text. Then open ${esc(P[1])} and paste it into a new post.`}</p></div>
  <div class="card"><h3>3. Paste the link to your post ${ptsB(pt('post'))}</h3><p>The link is the proof, the same for every platform.</p><input type="url" data-f="surl" value="${esc(F('surl'))}" placeholder="https://…"><div class="acts"><button class="btn" data-act="post">Save my post</button></div></div>` : ''}
  <div class="card" id="myposts"><h3>${ic('list')} My posts</h3>${S.posts.length ? S.posts.map(x => `<div class="linkrow"><span>${esc((PLAT.find(y => y[0] === x.platform) || [])[1] || x.platform)} · ${esc(day(x.at))}<small>${esc(x.url)}</small></span>${ptsB(pt('post'))}</div>`).join('') : '<p>No posts yet.</p>'}</div>`;
}

/* ---------- Actions ---------- */
const mySu = id => S.signups.find(x => x.action_id === id);
const aTime = a => a.starts_at ? new Date(a.starts_at).getTime() : null;
function actionCard(a, tint) {
  const su = mySu(a.id);
  return `<div class="card${tint ? ' tint' : ''}" data-action="${a.id}">${a.is_assignment ? '<span class="pill star">This week\'s assignment</span> ' : ''}<span class="pill">${esc(ATYPES[a.kind] || '')}</span> <span class="pill ${a.inperson ? 'blue' : ''}">${a.inperson ? 'In person' : 'Online or by phone'}</span>
    <h3 style="margin-top:6px">${esc(a.title)}</h3><p>${a.starts_at ? esc(when(a.starts_at)) : 'Any time'}${a.place ? ' · ' + esc(a.place) : a.area ? ' · ' + esc(a.area) : ''}</p>${a.what ? `<p>${esc(a.what)}</p>` : ''}
    <div class="apts">${ptsB(a.points_rsvp)} when you sign up ${ptsB(a.points_attend, a.inperson)} when the campaign confirms you ${a.inperson ? 'came' : 'did it'}</div>
    <div class="acts">${su && su.status === 'attended' ? '<span class="pill good">You took part</span>' : su && su.status === 'noshow' ? '<span class="pill mute">Marked as missed</span>'
        : su && su.status === 'going' ? `<span class="pill good">You are signed up</span><button class="btn quiet" data-rsvp="${a.id}" data-going="0">Cancel</button>`
          : a.is_full ? '<span class="pill mute">Full</span>' : `<button class="btn" data-rsvp="${a.id}" data-going="1">Sign up</button>`}
    ${a.kind === 'social' ? '<button class="btn ghost" data-tab="share">Open Share</button>' : ''}${a.link ? `<a class="btn ghost" href="${esc(a.link)}" target="_blank" rel="noopener">Open link</a>` : ''}</div></div>`;
}
const hostCard = () => S.me.host_offer_at
  ? `<div class="card tint" id="hostc"><h3>Would you host one?</h3><p class="note" style="margin:0">You told the campaign you are interested. The campaign manager will be in touch within 2 days about a date.</p></div>`
  : `<div class="card tint" id="hostc"><h3>Would you host one?</h3><p>A meet-and-greet takes a living room and ten invitations. The campaign brings the rest.</p><div class="acts"><button class="btn ghost small" data-act="host">Tell the campaign I’m interested</button></div></div>`;
function pActions() {
  const mine = (S.atab || 'mine') === 'mine', now = Date.now(), day = 864e5, pub = S.actions.filter(a => a.published), byTime = (a, b) => (aTime(a) || 9e15) - (aTime(b) || 9e15);
  const ahead = a => aTime(a) === null || aTime(a) >= now - 6 * 36e5, live = s => s && s.status !== 'cancelled';
  const tabs = `<div class="chips" id="atabs"><button class="chip${mine ? ' on' : ''}" data-atab="mine">My assignments</button><button class="chip${mine ? '' : ' on'}" data-atab="all">All actions</button></div>`;
  const sub = t => `<h3 class="asub">${t}</h3>`;
  if (mine) {
    const asg = pub.filter(a => a.is_assignment && ahead(a)).sort(byTime);
    const signed = pub.filter(a => !a.is_assignment && live(mySu(a.id)) && (ahead(a) || aTime(a) >= now - 14 * day)).sort(byTime);
    const asked = pub.filter(a => !a.is_assignment && !live(mySu(a.id)) && ahead(a) && (aTime(a) === null || aTime(a) <= now + 7 * day)).sort(byTime);
    return `<h2>Actions</h2><p class="sub">What the campaign is asking of you this week.</p>${tabs}
    <div id="asgbox">${asg.map(a => actionCard(a, true)).join('') || '<div class="card lock"><p><b>This week’s assignment</b> is not posted yet. The campaign adds one here each week: a post to share, or a few people to text.</p></div>'}</div>
    ${sub('You signed up')}<div id="asigned">${signed.map(a => actionCard(a)).join('') || '<div class="card lock"><p>Nothing yet. When you tap <b>Sign up</b>, it shows here.</p></div>'}</div>
    ${sub('The campaign is asking this week')}<div id="aasked">${asked.map(a => actionCard(a)).join('') || '<div class="card lock"><p>Nothing else in the next 7 days. See <b>All actions</b> for everything the campaign has going.</p></div>'}</div>
    <div class="acts"><button class="btn ghost small" data-atab="all">See all actions</button></div>
    ${hostCard()}`;
  }
  const f = S.afilter, w = S.awhen || 'any';
  const A = pub.filter(a => ahead(a) && (f === 'all' || (f === 'in') === a.inperson) && (w === 'any' || aTime(a) === null || (w === 'week' ? aTime(a) <= now + 7 * day : aTime(a) > now + 7 * day && aTime(a) <= now + 14 * day))).sort(byTime);
  return `<h2>Actions</h2><p class="sub">Everything the campaign has going, and where you can pitch in.</p>${tabs}
  <div class="card" id="afind"><h3>Find an action</h3><div class="chips" style="margin-bottom:8px">${[['week', 'This week'], ['next', 'Next week'], ['any', 'Any time']].map(([k, l]) => `<button class="chip${w === k ? ' on' : ''}" data-awhen="${k}">${l}</button>`).join('')}</div>
    <div class="chips">${[['all', 'All'], ['on', 'Online or by phone'], ['in', 'In person']].map(([k, l]) => `<button class="chip${f === k ? ' on' : ''}" data-afilter="${k}">${l}</button>`).join('')}</div></div>
  <div id="aall">${A.map(a => actionCard(a)).join('') || '<div class="card lock"><p>Nothing matches. Try “Any time”, or check back: the campaign adds events and shifts here.</p></div>'}</div>`;
}

const guideState = () => { let v = ''; try { v = localStorage.getItem('tb_tour') || ''; } catch (e) {} return v === 'done' ? 'Finished. Tap to go through it again.' : /^\d+$/.test(v) && +v > 0 ? `Welcome to Base Run Go: step ${+v + 1} of ${GUIDE.length}. Tap to carry on.` : 'Welcome to Base Run Go: set up your contacts, first text and first post.'; };
/* ---------- Me ---------- */
function pMe() {
  const L = level(), sec = S.meOpen || '', join = location.origin + '/?join=' + S.me.link_code;
  const prog = `<p><b>${S.points} points</b> · ${esc(L.name)}</p><p class="note"><span class="pts">+5</span> yellow is from your phone. <span class="pts inp">+50</span> navy is volunteering in person.</p>
    ${S.pts.length ? S.pts.slice(0, 40).map(p => `<div class="linkrow"><span>${esc(PKIND[p.kind] || p.kind)}<small>${esc(day(p.at))}</small></span>${ptsB(p.points, p.inperson)}</div>`).join('') : '<p>No points yet. Reach out to someone in your base to start.</p>'}`;
  const board = S.board ? `<h3>Supporters</h3>${S.board.people.map((r, i) => `<div class="linkrow"><span>${i + 1}. ${esc(r.name)}${r.is_me ? ' (you)' : ''}<small>${esc(r.team || '')}</small></span><b>${r.points}</b></div>`).join('')}
    <h3 style="margin-top:12px">Neighborhood teams</h3>${S.board.teams.filter(t => t.members > 0).map(t => `<div class="linkrow"><span>${esc(t.team)}<small>${t.members} ${t.members == 1 ? 'supporter' : 'supporters'}</small></span><b>${t.points}</b></div>`).join('') || '<p>No teams yet.</p>'}` : '<p class="spin">Loading…</p>';
  const mineD = `<label class="f">What you like to be called<input type="text" data-f="mpref" value="${esc(S.form.mpref ?? (S.me.preferred_name || ''))}"></label>
    <label class="f">Mobile number<input type="tel" data-f="mphone" value="${esc(S.form.mphone ?? fmtPhone(S.me.phone))}"></label>
    <label class="f">Neighborhood team<select data-f="mteam"><option value="">None</option>${S.teams.map(t => opt(t.name, t.name, S.form.mteam ?? (S.teams.find(x => x.id === S.me.team_id) || {}).name)).join('')}</select></label>
    <p class="note">Signed in as ${esc(S.me.email)}</p><div class="acts"><button class="btn" data-act="saveme">Save</button></div>`;
  const inv = `<p>Know someone who would be good at this? Send them your link. The campaign approves each person before they get in.</p><div class="msgbox" id="joinlink">${esc(join)}</div><div class="acts"><button class="btn ghost" data-act="copyjoin">Copy my link</button></div>`;
  const secs = [['prog', 'star', 'My progress', 'Points and level', prog], ['board', 'users', 'Leaderboard', 'Supporters and neighborhood teams', board],
  ['bulk', 'plus', 'Bulk contact upload', 'Add many people from a contacts file', null], ['inv', 'link', 'Invite a friend to Base Run Go', 'Your personal link', inv], ['mine', 'me', 'My details', 'Name, number, neighborhood', mineD]];
  return `<h2>Me</h2>${S.staff ? `<button class="msec" id="hubbtn" data-act="hub">${ic('check')}<span><b>Staff hub</b><small>Approve supporters, outreach record, actions</small></span></button>` : ''}
  <button class="msec go" id="guidebtn" data-act="tour"><i class="badge">${ic('star')}</i><span><b>Launch guide</b><small>${guideState()}</small></span><em aria-hidden="true">›</em></button>
  ${secs.map(([k, i, b, s, html]) => `<button class="msec${sec === k ? ' on' : ''}" id="ms-${k}" data-msec="${k}">${ic(i)}<span><b>${b}</b><small>${s}</small></span></button>${sec === k && html ? `<div class="card">${html}</div>` : ''}`).join('')}
  <div class="acts"><button class="btn quiet" data-act="signout">Sign out</button></div>`;
}

/* ---------- staff hub ---------- */
async function loadHub() {
  const [over, people, outreach, voters, cal, vet, reqs, links] = await Promise.all([API.rpc('hub_overview'), API.list('supporters'), API.rpc('staff_outreach', { p_limit: 200 }), API.rpc('staff_voters_status', { p_recheck: false }), API.rpc('staff_calendar').catch(() => ({})), API.rpc('staff_vetting').catch(() => ({})), API.rpc('staff_requests').catch(() => []), API.rpc('staff_links').catch(() => [])]);
  S.hub = { over, people: people.sort((a, b) => a.last_name.localeCompare(b.last_name)), outreach, voters, cal: cal || {}, vet: vet || {}, reqs: reqs || [], links: links || [] };
}
function pHub() {
  const H = S.hub, sec = S.view.sec || 'over';
  if (!H) return `<p class="spin">Loading…</p>`;
  const tabs = `<h2>Staff hub</h2><div class="hubnav">${[['over', 'Overview'], ['people', 'Supporters'], ['outreach', 'Outreach record'], ['actions', 'Actions'], ['kits', 'Post templates'], ['voters', 'Voter list']].map(([k, l]) => `<button class="chip${sec === k ? ' on' : ''}" data-hsec="${k}">${l}</button>`).join('')}</div>`;
  const tname = id => (S.teams.find(t => t.id === id) || {}).name || '';
  if (sec === 'over') {
    const o = H.over, t = (n, l) => `<div class="tile"><b>${n}</b><span>${l}</span></div>`;
    return tabs + hubAttention(H) + `<div class="tiles" id="hubtiles" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">${t(o.supporters.approved, 'Supporters approved')}${t(o.supporters.pending, 'Waiting for approval')}${t(o.supporters.active, 'Active in the last 7 days')}${t(o.supporters.quiet, 'Quiet 14 days or more')}
    ${t(o.contacts.all, 'People in supporters\' bases')}${t(o.contacts.registered, 'Registered in Ward 4')}${t(o.contacts.reached, 'Talked with')}${t(o.contacts.first, 'Will rank Karim first')}${t(o.contacts.second, 'Will rank Karim second')}${t(o.contacts.resting, 'Resting')}
    ${t(o.voters_reached, 'Voters reached')}${t(o.messages_7d, 'Messages in 7 days')}${t(o.posts, 'Posts shared')}${t(o.signups.going, 'Signed up for actions')}${t(o.signups.attended, 'Took part')}</div>`;
  }
  if (sec === 'people') {
    const pend = H.people.filter(p => p.status === 'pending');
    return tabs + `${pend.length ? `<div class="card" id="pending"><h3>Waiting for approval</h3><p>Each person asked to join through a supporter's link and agreed to the rules. They are emailed when you approve or decline.</p>${pend.map(p => applicant(p, tname)).join('')}</div>` : ''}
    <div class="card"><h3>Add a supporter</h3><p>They sign in with this email. No password.</p><div class="two2"><label class="f">First name<input type="text" data-f="hfirst" value="${esc(F('hfirst'))}"></label><label class="f">Last name<input type="text" data-f="hlast" value="${esc(F('hlast'))}"></label></div>
    <div class="two2"><label class="f">Email<input type="email" data-f="hemail" value="${esc(F('hemail'))}"></label><label class="f">Neighborhood team<select data-f="hteam"><option value="">None</option>${S.teams.map(t => opt(t.name, t.name, F('hteam'))).join('')}</select></label></div>
    ${mailOn() ? `<label class="cb" id="hwelc"><input type="checkbox" data-f="hwelcome" ${S.form.hwelcome === false ? '' : 'checked'}> Email them a welcome with how to sign in</label>` : '<p class="note" id="hwelc">Email sending is not connected, so nobody is told automatically. Let them know they can sign in.</p>'}
    <div class="acts"><button class="btn" data-act="hadd">Add and approve</button></div></div>
    ${S.me.role === 'admin' ? rulesCard() : ''}
    <div class="card scroll"><p class="note" style="margin:0 0 6px">Tap a name to edit, remove or delete that person.</p><table class="t" id="ptable"><tr><th>Name</th><th>Email</th><th>Team</th><th>Voter</th><th>Role</th><th>Status</th><th>Last active</th><th></th></tr>${H.people.filter(p => p.status !== 'pending').map(p => `<tr><td>${p.role === 'supporter' || S.me.role === 'admin' ? `<button class="namebtn" data-act="pedit" data-id="${p.id}" title="Edit">${esc(p.first_name + ' ' + p.last_name)}</button>` : esc(p.first_name + ' ' + p.last_name)}</td><td>${esc(p.email)}</td><td>${esc(tname(p.team_id))}</td><td>${esc(VLABEL[vetOf(p).status || 'unverified'])}</td><td>${esc(p.role)}</td><td>${esc(p.status)}</td><td>${p.user_id ? esc(day(p.last_active_at)) : 'Not signed in yet'}</td><td class="rowacts">${p.role === 'supporter' || S.me.role === 'admin' ? `<button class="btn small ghost" data-act="pedit" data-id="${p.id}">Edit</button>` : ''}${p.id === S.me.id ? '' : p.status === 'approved' ? `<button class="btn small ghost" data-status="paused" data-sid="${p.id}">Pause</button>` : `<button class="btn small ghost" data-status="approved" data-sid="${p.id}">${p.status === 'removed' ? 'Restore' : 'Resume'}</button>`}</td></tr>${S.pEdit === p.id ? personEdit(p) : ''}`).join('')}</table></div>`;
  }
  if (sec === 'outreach') return tabs + `<div class="card scroll"><table class="t" id="otable"><tr><th>When</th><th>Supporter</th><th>Person</th><th>Voter record</th><th>How</th><th>Reply</th><th>Status</th><th>With now</th></tr>${H.outreach.map(o => `<tr><td>${esc(day(o.at))}</td><td>${esc(o.supporter)}</td><td>${esc(o.contact || 'Removed from list')}</td><td>${esc(o.crm_key || 'Not matched')}</td><td>${esc(o.offline ? 'Talked · ' : '')}${esc(VIA[o.channel] || o.channel)}${o.bulk ? ' (several)' : ''}</td><td>${o.replied_at ? 'Replied' : 'No reply'}</td><td>${o.hold ? 'Resting' : ''}</td><td>${esc(o.holder || '')}</td></tr>`).join('') || '<tr><td colspan="8">No outreach yet.</td></tr>'}</table></div>`;
  const linkc = `<div class="card" id="linkcard"><h3>Links supporters share</h3><p>Each supporter gets these in My toolkit with their own code on them. A website link passes through Base Run Go, which counts the tap and sends the visitor on. An ActBlue link goes straight to ActBlue with the supporter's code as its refcode, so donations show under that code in ActBlue's reports.</p>
    ${(H.links || []).map(l => `<div class="linkrow" data-slink="${esc(l.key)}"${l.active ? '' : ' style="opacity:.55"'}><span><b>${esc(l.label)}</b> ${l.active ? '' : '<span class="pill">Hidden</span>'}<small class="lurl">${esc(l.url)}</small><small>${l.track ? `${l.taps} ${l.taps === 1 ? 'tap' : 'taps'}${l.top.length ? ' · most: ' + l.top.slice(0, 3).map(t => esc(t.name) + ' ' + t.taps).join(', ') : ''}` : 'Credited in ActBlue by refcode'}</small></span><button class="btn small ghost" data-lshow="${esc(l.key)}" data-on="${l.active ? '0' : '1'}">${l.active ? 'Hide' : 'Show'}</button></div>`).join('')}
    <div class="two2" style="margin-top:10px"><label class="f">Name supporters see<input type="text" data-f="lklabel" value="${esc(F('lklabel'))}" placeholder="For example, Where Karim stands"></label><label class="f">Kind<select data-f="lkkind">${opt('site', 'A page on the campaign website', F('lkkind') || 'site')}${opt('actblue', 'An ActBlue donation form', F('lkkind') || 'site')}</select></label></div>
    <label class="f">Address<input type="url" data-f="lkurl" value="${esc(F('lkurl'))}" placeholder="https://www.marshallfordc.com/…"></label>
    <div class="acts"><button class="btn small" data-act="lsave">Add the link</button></div></div>`;
  if (sec === 'kits') return tabs + linkc + `<div class="card" id="kitform"><h3>New post template</h3><p>A caption and up to 10 pictures for supporters to post. On Share, supporters pick from the templates showing here, newest first. They get the caption on their clipboard and the pictures in their photos in one tap. Anyone with a picture's web address can open it, so upload only what is meant to be public.</p>
    <label class="f">Name<input type="text" data-f="ktitle" value="${esc(F('ktitle'))}" placeholder="For example, Launch week"></label>
    <label class="f">Caption<textarea data-f="kbody" placeholder="What supporters will post">${esc(F('kbody'))}</textarea></label>
    <label class="f">Pictures, in the order to post them (JPG or PNG)<input type="file" id="kitfiles" accept="image/jpeg,image/png,image/webp" multiple></label>
    <p class="note" id="kitpicked">${S.kitPick && S.kitPick.length ? S.kitPick.length + ' chosen' : ''}</p>
    <div class="acts"><button class="btn" data-act="ksave">Publish the template</button></div></div>
  ${S.kits.map(k => S.kitEdit === k.id ? `<div class="card" data-kitcard="${k.id}"><h3>Edit template</h3>
    <label class="f">Name<input type="text" data-f="etitle" value="${esc(F('etitle'))}"></label><label class="f">Caption<textarea data-f="ebody">${esc(F('ebody'))}</textarea></label>
    <p class="note">${k.images.length ? 'The pictures stay as they are. To change pictures, publish a new template and hide this one.' : 'To add pictures, publish a new template and hide this one.'}</p>
    <div class="acts"><button class="btn small" data-act="kupdate">Save changes</button><button class="btn small quiet" data-act="kcancel">Cancel</button></div></div>`
    : `<div class="card" data-kitcard="${k.id}"><h3>${esc(k.title)} <span class="pill ${k.active ? 'good' : 'mute'}">${k.active ? 'Showing to supporters' : 'Hidden'}</span></h3><div class="msgbox">${esc(k.body)}</div>
    ${k.images.length ? `<div class="thumbs">${k.images.map(i => `<img src="${esc(API.fileUrl(i))}" alt="">`).join('')}</div>` : '<p class="note">No pictures.</p>'}
    <div class="acts"><button class="btn small ghost" data-act="kedit" data-id="${k.id}">Edit</button><button class="btn small ghost" data-kit="${k.id}" data-to="${k.active ? 0 : 1}">${k.active ? 'Hide' : 'Show'}</button></div></div>`).join('') || '<div class="card"><p>No templates yet. Until there is one, supporters see a standard caption with no pictures.</p></div>'}`;
  if (sec === 'voters') {
    const vs = H.voters || {}, L = S.vload;
    return tabs + `<div class="card" id="vcard"><h3>Ward 4 voter list</h3><p><b id="vcount">${(vs.voters || 0).toLocaleString('en-US')}</b> voters loaded${vs.voters ? ` · ${vs.neighborhoods} neighborhoods · ${(vs.usually || 0).toLocaleString('en-US')} usually vote` : ''}.</p>
    <p>This is what Base Run Go checks names against. Supporters can see that a name is registered and the neighborhood, and a street name only when two voters share a name. The full address is for staff, in the search here.</p>
    ${S.me.role !== 'admin' ? '<p class="note">Only an admin can load the voter list.</p>' : L && L.busy ? `<p id="vprog"><b>Loading… ${L.done.toLocaleString('en-US')} of ${L.total.toLocaleString('en-US')}</b></p><p class="note">Keep this page open until it finishes.</p>`
        : `<div class="acts"><label class="btn">Choose the voter file<input type="file" id="voterfile" accept=".csv,text/csv" hidden></label></div>
    ${L && L.err ? `<p class="err">${esc(L.err)}</p>` : ''}${L && L.msg ? `<p id="vdone"><b>${esc(L.msg)}</b></p>` : ''}
    <p class="note" style="margin-top:8px">Get the file from the Base Run CRM: Base Run Hub, Rules and settings, “Voter list for the Base Run Go app”, Save the voter file. Loading it again updates people who changed and adds new ones. Delete the file from your computer afterwards.</p>`}</div>
    <div class="card" id="vsearch"><h3>Find a voter</h3><p>Staff only. Shows the full address. Every search is logged with your name.</p>
    <div class="two2"><input type="search" data-f="vq" value="${esc(F('vq'))}" placeholder="First and last name"><div><button class="btn" data-act="vsearch">Search</button></div></div>
    ${S.vres ? `<div class="scroll" style="margin-top:10px"><table class="t" id="vtable"><tr><th>Name</th><th>Address</th><th>Neighborhood</th><th>Precinct</th><th>Usually votes</th></tr>${S.vres.map(x => `<tr><td>${esc(vname({ first: x.first_name, mi: x.middle_initial, last: x.last_name, suffix: x.suffix }))}</td><td>${esc(x.address || '')}${x.unit ? ' · ' + esc(x.unit) : ''}</td><td>${esc(x.neighborhood || '')}</td><td>${esc(x.precinct || '')}</td><td>${x.usually_votes ? 'Yes' : 'No'}</td></tr>`).join('') || '<tr><td colspan="5">No voter matches.</td></tr>'}</table></div>` : ''}</div>`;
  }
  const kinds = Object.entries(ATYPES);
  return tabs + calCard(H.cal || {}) + `<details class="dd" id="addact"${S.addOpen || F('ntitle') || F('nplace') || F('nwhat') ? ' open' : ''}><summary>Add an action</summary><div class="in"><div class="card" style="margin-top:8px"><label class="f">Title<input type="text" data-f="ntitle" value="${esc(F('ntitle'))}"></label>
    <div class="two2"><label class="f">Kind<select data-f="nkind">${kinds.map(([k, l]) => opt(k, l, F('nkind') || 'mg')).join('')}</select></label><label class="f">Starts<input type="datetime-local" data-f="nstart" value="${esc(F('nstart'))}"></label></div>
    <div class="two2"><label class="f">Place<input type="text" data-f="nplace" value="${esc(F('nplace'))}"></label><label class="f">Neighborhood<input type="text" data-f="narea" value="${esc(F('narea'))}"></label></div>
    <label class="f">What to expect<input type="text" data-f="nwhat" value="${esc(F('nwhat'))}"></label>
    <div class="two2"><label class="f">Points for signing up<input type="number" data-f="nrsvp" value="${esc(F('nrsvp') || '5')}"></label><label class="f">Points for taking part<input type="number" data-f="natt" value="${esc(F('natt') || '30')}"></label></div>
    <label class="cb"><input type="checkbox" data-f="ninp" ${F('ninp') ? 'checked' : ''}> In person (navy points)</label><label class="cb"><input type="checkbox" data-f="nasg" ${F('nasg') ? 'checked' : ''}> This week's assignment</label>
    <label class="f">Email to tell when someone signs up (optional)<input type="email" data-f="nnotify" value="${esc(F('nnotify'))}" placeholder="${esc((H.cal || {}).notify || 'Uses the campaign’s address')}"></label>
    <div class="acts"><button class="btn" data-act="nsave">Add and publish</button></div></div></div></details>
  ${S.actions.map(a => {
    const su = S.allSignups.filter(s => s.action_id === a.id && s.status !== 'cancelled');
    if (S.actEdit === a.id) return actEditCard(a, kinds);
    return `<div class="card" data-haction="${a.id}"><h3>${esc(a.title)} <span class="pill ${a.published ? 'good' : 'mute'}">${a.published ? 'Published' : 'Hidden'}</span>${a.cal_uid ? ` <span class="pill ${a.cal_gone ? 'warn' : 'blue'}">${a.cal_gone ? 'No longer on the calendar' : 'From the calendar'}</span>` : ''}</h3><p>${esc(ATYPES[a.kind] || '')}${a.starts_at ? ' · ' + esc(when(a.starts_at)) : ''} · ${ptsB(a.points_rsvp)} ${ptsB(a.points_attend, a.inperson)}</p>
    ${su.map(s => { const p = H.people.find(x => x.id === s.supporter_id) || {}; return `<div class="linkrow"><span>${esc((p.first_name || '') + ' ' + (p.last_name || ''))}<small>${esc(s.status)}</small></span><button class="btn small" data-confirm="${a.id}" data-sid="${s.supporter_id}" data-came="1">Came</button><button class="btn small ghost" data-confirm="${a.id}" data-sid="${s.supporter_id}" data-came="0">Missed</button></div>`; }).join('') || '<p class="note">No sign-ups yet.</p>'}
    <div class="acts"><button class="btn small ghost" data-act="aedit" data-id="${a.id}">Edit</button><button class="btn small ghost" data-publish="${a.id}" data-to="${a.published ? 0 : 1}">${a.published ? 'Hide' : 'Publish'}</button></div></div>`;
  }).join('')}`;
}

const CALHOST = h => /google/.test(h || '') ? 'Google Calendar' : /outlook/.test(h || '') ? 'Outlook' : /icloud/.test(h || '') ? 'iCloud Calendar' : 'the calendar';
const localInput = t => { if (!t) return ''; const d = new Date(t), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
/* what staff should follow up on: fresh sign-ups and offers to host. The promise to supporters is a reply within 2 days. */
function hubAttention(H) {
  const who = id => { const p = H.people.find(x => x.id === id) || {}; return ((p.first_name || '') + ' ' + (p.last_name || '')).trim() || 'A supporter'; }, act = id => (S.actions.find(a => a.id === id) || {}).title || 'an action';
  const fresh = S.allSignups.filter(x => x.status === 'going' && Date.now() - new Date(x.at).getTime() < 7 * 864e5).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const hosts = H.people.filter(p => p.host_offer_at && !p.host_seen_at);
  const reqs = H.reqs || [];
  if (!fresh.length && !hosts.length && !reqs.length) return '';
  return `<div class="card" id="attn"><h3>Needs a follow-up</h3>
    ${reqs.map(r => `<div class="linkrow" data-req="${r.id}"><span><b>${esc(r.who)}</b> would like: ${esc(r.want)}<small>${esc(day(r.at))} · in ${esc(r.by)}’s My base · ${esc(r.by_email)}${r.voter ? ' · registered Ward 4 voter' : ''} · reply within 2 days</small></span><button class="btn small" data-reqseen="${r.id}">Handled</button></div>`).join('')}
    ${hosts.map(p => `<div class="linkrow"><span><b>${esc(who(p.id))}</b> offered to host a meet-and-greet<small>${esc(day(p.host_offer_at))} · ${esc(p.email)} · reply within 2 days</small></span><button class="btn small" data-hostseen="${p.id}">Contacted</button></div>`).join('')}
    ${fresh.length ? `<p style="margin-top:${hosts.length ? 8 : 0}px"><b>${fresh.length}</b> ${fresh.length === 1 ? 'sign-up' : 'sign-ups'} in the last 7 days.</p>${fresh.slice(0, 6).map(x => `<div class="linkrow"><span>${esc(who(x.supporter_id))}<small>${esc(act(x.action_id))} · signed up ${esc(day(x.at))}</small></span></div>`).join('')}<div class="acts"><button class="btn small ghost" data-hsec="actions">Open Actions to confirm who came</button></div>` : ''}</div>`;
}
/* the campaign calendar: connected once by an admin with the calendar's private iCal link, then read every 15 minutes */
const VLABEL = { ward4: 'Ward 4 voter', dc_other: 'Non-Ward 4 DC registered voter', unverified: 'Not verified' };
const vetOf = p => ((S.hub || {}).vet || {})[p.id] || {};
const voterLine = v => [v.neighborhood, v.address, v.precinct ? 'Precinct ' + v.precinct : ''].filter(Boolean).join(' · ');
function voterNow(p) { const V = vetOf(p), st = V.status || 'unverified'; return st === 'ward4' && V.voter ? 'w:' + V.voter.ref : st === 'dc_other' ? 'dc_other' : 'unverified'; }
function voterVal(p, key) {   // what the picker shows: what staff chose, else what is saved, else the one voter whose house number matches
  if (S.form[key] !== undefined) return S.form[key];
  const V = vetOf(p), same = (V.matches || []).filter(m => m.same_address);
  return voterNow(p) === 'unverified' && same.length === 1 ? 'w:' + same[0].ref : voterNow(p);
}
function voterSelect(p, key) {
  const V = vetOf(p), cur = (V.status === 'ward4' && V.voter) || null, o = [];
  if (cur) o.push(['w:' + cur.ref, 'Ward 4 registered voter: ' + voterLine(cur)]);
  (V.matches || []).filter(m => !cur || m.ref !== cur.ref).forEach(m => o.push(['w:' + m.ref, 'Ward 4 registered voter: ' + voterLine(m) + (m.same_address ? ' (same house number)' : '')]));
  o.push(['dc_other', 'Non-Ward 4 DC registered voter'], ['unverified', 'Not verified']);
  return `<select data-f="${key}">${o.map(([v, l]) => opt(v, l, voterVal(p, key))).join('')}</select>`;
}
async function saveVoter(p, key) {
  const val = voterVal(p, key); if (val === voterNow(p)) return;
  await API.rpc('staff_set_voter', val.startsWith('w:') ? { p_supporter: p.id, p_status: 'ward4', p_ref: val.slice(2) } : { p_supporter: p.id, p_status: val });
}
const voterNote = p => { const V = vetOf(p), n = (V.matches || []).length;
  return V.status === 'ward4' || V.status === 'dc_other' ? '' : (n ? `${n} ${n === 1 ? 'person' : 'people'} on the Ward 4 voter list ${n === 1 ? 'has' : 'have'} this name.` : 'Nobody on the Ward 4 voter list has this name.') + ' Base Run Go holds only the Ward 4 list, so a voter registered elsewhere in DC has to be checked with the Board of Elections.'; };
function applicant(p, tname) {
  const V = vetOf(p), inv = ((S.hub || {}).people || []).find(x => x.id === p.invited_by), ask = S.pDecl === p.id;
  return `<div class="appl" data-appl="${p.id}"><div><b>${esc(p.first_name + ' ' + p.last_name)}</b><small> · ${esc(p.email)}${p.phone ? ' · ' + esc(p.phone.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3')) : ''}</small></div>
    <small>${V.address ? 'Address given: ' + esc(V.address) : 'No address given'}${inv ? ' · Invited by ' + esc(inv.first_name + ' ' + inv.last_name) : ''}${tname(p.team_id) ? ' · Team ' + esc(tname(p.team_id)) : ''}</small>
    <label class="f">Voter registration${voterSelect(p, 'vs_' + p.id)}</label><p class="note">${voterNote(p)}</p>
    <div class="acts">${ask ? `<span><b>Decline ${esc(p.first_name)}?</b> They get a short, polite email.</span><button class="btn small" data-act="pdeclyes" data-id="${p.id}">Yes, decline</button><button class="btn small ghost" data-act="pdeclno">Keep waiting</button>`
      : `<button class="btn small" data-act="papprove" data-id="${p.id}">Approve</button><button class="btn small ghost" data-act="pdecl" data-id="${p.id}">Decline</button>`}</div></div>`;
}
function rulesCard() {
  const rules = ((cfg('conduct') || {}).rules) || [];
  return `<div class="card"><details class="dd" id="rulesed"><summary>Rules supporters agree to (${rules.length})</summary><div class="in">
    <p>People asking to join see these and tick a box to agree. They also go out in the welcome and approval emails. One rule per line.</p>
    <textarea data-f="rulestx" rows="${Math.max(6, rules.length + 2)}" style="width:100%">${esc(S.form.rulestx !== undefined ? S.form.rulestx : rules.join('\n'))}</textarea>
    <div class="acts"><button class="btn small" data-act="rsave">Save the rules</button></div></div></details></div>`;
}
const mailOn = () => { const M = ((S.hub || {}).cal || {}).mail || {}; return !!(M.key && M.from); };
function personEdit(p) {
  const admin = S.me.role === 'admin', self = p.id === S.me.id, E = (k, d) => S.form['pe_' + k] !== undefined ? S.form['pe_' + k] : d;
  const full = esc(p.first_name + ' ' + p.last_name), team = (S.teams.find(t => t.id === p.team_id) || {}).name || '';
  const more = self ? '' : `<div class="acts" id="pmore" style="margin-top:12px;border-top:1px solid var(--line);padding-top:12px">
      ${p.status === 'approved' && mailOn() ? `<button class="btn small ghost" data-act="pwelcome">${p.welcomed_at ? 'Send the welcome email again' : 'Send a welcome email'}</button>` : ''}
      ${p.status === 'removed' ? `<button class="btn small ghost" data-status="approved" data-sid="${p.id}">Restore access</button>` : `<button class="btn small ghost" data-status="removed" data-sid="${p.id}">Remove</button>`}
      ${p.user_id ? '' : S.pDel === p.id ? `<span id="pdelask"><b>Delete ${full} for good?</b> This cannot be undone.</span><button class="btn small" data-act="pdelyes">Yes, delete</button><button class="btn small ghost" data-act="pdelno">Keep</button>` : '<button class="btn small ghost" data-act="pdel">Delete</button>'}</div>
    <p class="note">${p.welcomed_at ? 'Welcome email sent ' + esc(day(p.welcomed_at)) + '. ' : ''}<b>Remove</b> ends their access and keeps their record; it can be restored. ${p.user_id ? 'Someone who has signed in cannot be deleted, so the outreach record stays whole.' : '<b>Delete</b> erases someone added by mistake. It is only offered while they have never signed in.'}</p>`;
  return `<tr id="pedit"><td colspan="8"><div class="in">
    <div class="two2"><label class="f">First name<input type="text" data-f="pe_first" value="${esc(E('first', p.first_name))}"></label><label class="f">Last name<input type="text" data-f="pe_last" value="${esc(E('last', p.last_name))}"></label></div>
    <div class="two2"><label class="f">Email<input type="email" data-f="pe_email" value="${esc(E('email', p.email))}"${self ? ' disabled' : ''}></label><label class="f">Neighborhood team<select data-f="pe_team"><option value="">None</option>${S.teams.map(t => opt(t.name, t.name, E('team', team))).join('')}</select></label></div>
    ${admin && !self ? `<label class="f">Role<select data-f="pe_role">${[['supporter', 'Supporter'], ['staff', 'Staff: can use the Staff hub'], ['admin', 'Admin: staff, plus settings, roles and calendars']].map(([v, l]) => opt(v, l, E('role', p.role))).join('')}</select></label>` : ''}
    <label class="f">Voter registration${voterSelect(p, 'pe_voter')}</label>
    <p class="note">${vetOf(p).address ? 'Address given: ' + esc(vetOf(p).address) + '. ' : ''}${voterNote(p)}</p>
    <p class="note">${self ? 'Another admin changes your own email and role.' : p.user_id ? 'If you change the email, they sign in with the new address from then on. Their list and points stay with them.' : 'They sign in with this email.'}</p>
    <div class="acts"><button class="btn small" data-act="psave">Save changes</button><button class="btn small ghost" data-act="pcancel">Cancel</button></div>${more}</div></td></tr>`;
}
function calCard(C) {
  const admin = S.me.role === 'admin', cals = C.calendars || [], n = (x, w) => x + ' ' + w + (x === 1 ? '' : 's');
  const M = C.mail || {}, mailOn = !!(M.key && M.from);
  const one = c => { const L = c.last || {}, bad = c.last_ok === false;
    const left = c.last_ok ? [L.all_day_left_out ? n(L.all_day_left_out, 'all-day event') + ' left out' : '', L.repeats_first_date_only ? n(L.repeats_first_date_only, 'monthly or yearly repeat') + ' brought in for the first date only' : ''].filter(Boolean).join(' · ') : '';
    return `<div class="linkrow" data-cal="${c.id}"><span><b>${esc(c.label)}</b> · ${esc(CALHOST(c.host))} <span class="pill ${bad ? 'warn' : 'good'}">${bad ? 'Could not be read' : 'Connected'}</span>
      <small>${bad ? esc(L.error || 'The calendar could not be reached.') + ' The actions already here are unchanged.' : `${c.upcoming || 0} upcoming · ${c.hidden || 0} hidden, waiting for you to publish`}${c.last_at ? ' · checked ' + esc(when(c.last_at)) : ''}${left ? ' · ' + esc(left) : ''}</small>
      <small>Sign-ups for its events go to ${c.notify ? `<b>${esc(c.notify)}</b>` : 'the campaign’s address'}</small></span>${admin ? `<button class="btn small quiet" data-caloff="${c.id}">Disconnect</button>` : ''}</div>`; };
  const addOpen = S.calAdd || F('calurl') || F('calname') || F('calemail');
  return `<div class="card" id="calcard"><h3>Campaign calendars</h3>
    ${cals.length ? `<p>Base Run Go reads ${cals.length === 1 ? 'this calendar' : 'these calendars'} every 15 minutes. New events arrive hidden: open Edit to set the kind, points and what to expect, then Publish. The title, time and place follow the calendar; its notes are never copied.</p>${cals.map(one).join('')}<div class="acts"><button class="btn small" data-act="calsync">Check now</button></div>`
      : `<p>No calendar is connected yet.${admin ? ' Connect a Google or Outlook calendar and its events show up here as hidden actions for you to publish.' : ' An admin can connect one.'}</p>`}
    ${admin ? `<details class="dd" id="caladd" style="margin-top:10px"${addOpen ? ' open' : ''}><summary>Connect ${cals.length ? 'another' : 'a'} calendar</summary><div class="in">
      <label class="f" style="margin-top:8px">Whose calendar is it?<input type="text" data-f="calname" value="${esc(F('calname'))}" placeholder="For example, Field director"></label>
      <label class="f">The calendar's private iCal link<input type="url" data-f="calurl" value="${esc(F('calurl'))}" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" autocomplete="off"></label>
      <label class="f">Email to tell when someone signs up for its events<input type="email" data-f="calemail" value="${esc(F('calemail'))}" placeholder="Leave empty to use the calendar's own address"></label>
      <div class="acts"><button class="btn" data-act="calon">Connect the calendar</button></div>
      <p class="note">Google Calendar: in the calendar's settings, copy "Secret address in iCal format". Outlook: publish the calendar and copy its ICS link. Anyone who has this link can read the whole calendar, so paste it only here.</p></div></details>` : ''}</div>
  <div class="card" id="notifycard"><h3>Who is told about sign-ups</h3>
    <p>When a supporter signs up for an action, Base Run Go writes a message to the address set on that action. If there is none, it goes to the action's calendar address, and otherwise to the campaign's address here. Offers to host go to the campaign's address.</p>
    <label class="f">The campaign's address<input type="email" data-f="nemail" value="${esc(S.form.nemail !== undefined ? S.form.nemail : (C.notify || ''))}" placeholder="crm@…"${admin ? '' : ' disabled'}></label>
    <label class="f">Send these emails from<input type="email" data-f="nfrom" value="${esc(S.form.nfrom !== undefined ? S.form.nfrom : (M.from || ''))}" placeholder="touchbase@…"${admin ? '' : ' disabled'}></label>
    <p class="note">The “from” address has to be on the domain the campaign verified with its email service. Replies go to the campaign's address.</p>
    ${admin ? `<div class="acts"><button class="btn small" data-act="nset">Save</button>${mailOn && C.notify ? '<button class="btn small ghost" data-act="ntest">Send a test</button>' : ''}</div>` : ''}
    <p class="note" id="nmail">${mailOn ? `<b>Email sending is on.</b> A message goes out within a minute of a sign-up.${M.last_sent ? ' Last one sent ' + esc(new Date(M.last_sent).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + '.' : ''}`
      : `<b>Email sending is not connected yet.</b> ${!M.key ? 'The email service key has not been stored.' : 'Add the address these emails are sent from, then save.'} Messages are being kept, not sent. Until it is connected, watch “Needs a follow-up” on the Overview.`}</p>
    ${M.failed ? `<p class="note" id="nfail"><b>${M.failed}</b> could not be sent. ${esc(M.error || '')}</p>` : ''}
    <p class="note" id="nwait"><b>${C.waiting || 0}</b> waiting to be sent · <b>${C.sent || 0}</b> sent.</p></div>`;
}
function actEditCard(a, kinds) {
  const E = k => F('e_' + k), cal = !!a.cal_uid;
  return `<div class="card" data-haction="${a.id}" id="actedit"><h3>Edit: ${esc(a.title)}</h3>
    ${cal ? '<p class="note">This came from the calendar. Change its title, time or place there and Base Run Go will follow.</p>'
      : `<label class="f">Title<input type="text" data-f="e_title" value="${esc(E('title'))}"></label><div class="two2"><label class="f">Starts<input type="datetime-local" data-f="e_start" value="${esc(E('start'))}"></label><label class="f">Place<input type="text" data-f="e_place" value="${esc(E('place'))}"></label></div>`}
    <div class="two2"><label class="f">Kind<select data-f="e_kind">${kinds.map(([k, l]) => opt(k, l, E('kind'))).join('')}</select></label><label class="f">Neighborhood<input type="text" data-f="e_area" value="${esc(E('area'))}"></label></div>
    <label class="f">What to expect<input type="text" data-f="e_what" value="${esc(E('what'))}"></label>
    <label class="f">Link for details or sign-up (optional)<input type="url" data-f="e_link" value="${esc(E('link'))}" placeholder="https://…"></label>
    <label class="f">Email to tell when someone signs up (optional)<input type="email" data-f="e_notify" value="${esc(E('notify'))}" placeholder="${esc(cal ? 'Uses its calendar’s address' : ((S.hub.cal || {}).notify || 'Uses the campaign’s address'))}"></label>
    <div class="two2"><label class="f">Points for signing up<input type="number" data-f="e_rsvp" value="${esc(E('rsvp'))}"></label><label class="f">Points for taking part<input type="number" data-f="e_att" value="${esc(E('att'))}"></label></div>
    <label class="cb"><input type="checkbox" data-f="e_inp" ${E('inp') ? 'checked' : ''}> In person (navy points)</label><label class="cb"><input type="checkbox" data-f="e_asg" ${E('asg') ? 'checked' : ''}> This week's assignment</label><label class="cb"><input type="checkbox" data-f="e_full" ${E('full') ? 'checked' : ''}> Full: no more sign-ups</label>
    <div class="acts"><button class="btn small" data-act="asave">Save</button>${a.published ? '' : '<button class="btn small ghost" data-act="asavepub">Save and publish</button>'}<button class="btn small quiet" data-act="acancel">Cancel</button></div></div>`;
}
/* load the voter file the Base Run CRM saves: key, first, last, neighborhood, precinct, usually_votes */
async function loadVoters(text) {
  const rows = parseDelimited(text), L = S.vload = { busy: false, done: 0, total: 0, err: '', msg: '' };
  const h = (rows[0] || []).map(x => x.trim().toLowerCase()), want = ['key', 'first', 'middle', 'suffix', 'last', 'neighborhood', 'precinct', 'usually_votes', 'address', 'unit', 'household'], ix = want.map(w => h.indexOf(w));
  if (ix.some(i => i < 0) || h.some(x => x && !want.includes(x))) { L.err = 'That is not the current voter file from the Base Run CRM. Save a fresh one there and choose it here.'; return render(); }
  const all = rows.slice(1).map(r => ({ k: r[ix[0]], f: r[ix[1]], m: r[ix[2]], s: r[ix[3]], l: r[ix[4]], n: r[ix[5]], p: r[ix[6]], u: /^(1|true|y|yes)$/i.test(String(r[ix[7]]).trim()), a: r[ix[8]], un: r[ix[9]], h: r[ix[10]] })).filter(r => r.k && r.f && r.l);
  if (!all.length) { L.err = 'The file has no voters in it.'; return render(); }
  L.busy = true; L.total = all.length; render();
  try {
    for (let i = 0; i < all.length; i += 2000) { await API.rpc('staff_load_voters', { p: all.slice(i, i + 2000) }); L.done = Math.min(all.length, i + 2000); if (S.view && S.view.sec === 'voters') render(); }
    const st = await API.rpc('staff_voters_status', { p_recheck: true });
    if (S.hub) S.hub.voters = st;
    L.msg = `Done. ${st.voters.toLocaleString('en-US')} voters are loaded${st.rechecked ? `, and ${st.rechecked} people on supporters' lists were checked again` : ''}.`;
    await refresh();
  } catch (e) { L.err = 'Stopped after ' + L.done.toLocaleString('en-US') + ' voters: ' + e.message + ' You can load the same file again; nothing is doubled.'; }
  L.busy = false; render();
}

/* ---------- actions ---------- */
const upd = (id, p) => run(() => { S.keepScroll = true; return API.rpc('update_contact', { p_contact: id, p }); });
const copy = async (text, msg) => { try { await navigator.clipboard.writeText(text); toast(msg || 'Copied'); } catch (e) { toast('Press and hold the text to copy it'); } };
const ACT = {
  back() { const fix = S.view && S.view.fix; S.look = null; delete S.form.aref; delete S.form.ahood; if (fix) { S.form.afirst = ''; S.form.alast = ''; } S.view = fix ? { v: 'person', id: fix } : null; render(); },
  gohome() { if (S.state !== 'approved') return; S.look = null; delete S.form.aref; delete S.form.ahood; S.view = null; S.tab = 'home'; render(); $('#body').scrollTop = 0; },
  reload() { S.state = 'loading'; render(); boot(); },
  async signin() {
    const email = String(F('email')).trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return toast('Enter your email address');
    const code = store.get(JOIN_KEY);
    try { await API.signIn(email, location.origin + '/' + (code ? '?join=' + encodeURIComponent(code) : '')); S.sentTo = email; }
    catch (e) { toast(e.message); }
    render();
  },
  async signout() { await API.signOut(); S.state = 'out'; S.me = null; S.view = null; S.sentTo = ''; render(); },
  join() {
    if (!F('jfirst') || !F('jlast')) return toast('Enter your first and last name');
    if (!F('jagree')) return toast('Tick the box to agree to the rules');
    run(() => API.rpc('request_access', { p_first: F('jfirst'), p_last: F('jlast'), p_phone: F('jphone'), p_team: F('jteam') || '', p_code: store.get(JOIN_KEY), p_address: F('jaddr'), p_agree: !!F('jagree') }));
  },
  add() { S.look = null; delete S.form.ahood; delete S.form.aref; S.form.asrc = ''; S.view = { v: 'add' }; render(); },
  addq() { const t = S.q.trim().split(/\s+/); S.form.afirst = t.shift() || ''; S.form.alast = t.join(' '); S.form.asrc = ''; delete S.form.ahood; delete S.form.aref; S.look = null; S.q = ''; S.view = { v: 'add' }; render(); if (S.form.afirst.length > 1 && S.form.alast.length > 1) ACT.lookup(); },
  fixmatch() {
    const c = byId(S.view.id); S.form.afirst = c.first_name; S.form.alast = c.last_name; delete S.form.ahood; delete S.form.aref; S.view = { v: 'add', fix: c.id };
    if (c.match_state === 'several') return ACT.lookup();
    S.look = { busy: true }; render();
    API.rpc('suggest_voters', { p_contact: c.id }).then(res => { S.look = { res }; }, e => { S.look = { err: e.message }; }).then(() => { if (S.view && S.view.fix === c.id) render(); });
  },
  fixsave() { const id = S.view.fix; run(async () => { await API.rpc('pick_voter', { p_contact: id, p_ref: F('aref') }); ['afirst', 'alast', 'ahood', 'aref'].forEach(k => delete S.form[k]); S.look = null; S.view = { v: 'person', id }; }, 'Confirmed as a Ward 4 voter'); },
  nostreet() { lookHomes(S.look.sel, null); },
  cantell() { lookDone(S.look.sel, null); S.keepScroll = true; render(); },
  lookup() {
    const first = String(F('afirst')).trim(), last = String(F('alast')).trim();
    if (first.replace(/[^A-Za-z]/g, '').length < 2 || last.replace(/[^A-Za-z]/g, '').length < 2) return toast('Type the full last name and at least two letters of the first name');
    delete S.form.ahood; delete S.form.aref; S.look = { busy: true }; S.keepScroll = true; render();
    API.rpc('find_voters', { p_first: first, p_last: last }).then(res => { S.look = { res }; }, e => { S.look = { err: e.message }; }).then(() => { if (S.view && S.view.v === 'add') { S.keepScroll = true; render(); } });
  },
  bulk() { S.view = { v: 'bulk' }; render(); },
  send() { S.view = { v: 'send', sel: {} }; render(); },
  addone() {
    if (!String(F('afirst')).trim()) return toast('Enter a first name');
    const online = F('asrc') === 'online';
    if (online && !F('aperm')) return toast('Add an online follower only after they say yes');
    const row = { first: F('afirst'), last: F('alast'), phone: F('aphone'), email: F('aemail'), newsletter_ok: !F('anonews'), source: online ? 'online' : 'manual' };
    if (online) Object.assign(row, { platform: F('aplat') || 'ig', did: F('adid') || 'react', permission: true }); else Object.assign(row, { how: F('ahow'), grp: F('agrp') });
    run(async () => {
      const r = await API.rpc('add_contacts', { p: [row] });
      if (!r.added) throw new Error('That person is already in your base');
      if (!online && F('aref')) await API.rpc('pick_voter', { p_contact: r.ids[0], p_ref: F('aref') });
      else if (!online && F('ahood')) await API.rpc('pick_neighborhood', { p_contact: r.ids[0], p_neighborhood: F('ahood') });
      ['afirst', 'alast', 'aphone', 'aemail', 'ahow', 'agrp', 'aperm', 'anonews', 'ahood', 'aref'].forEach(k => delete S.form[k]); S.look = null;
      S.view = { v: 'person', id: r.ids[0] }; S.tab = 'base';
    }, 'Added');
  },
  remove() { const id = S.view.id; if (!confirm('Remove this person from your base?')) return; run(async () => { await API.rpc('remove_contact', { p_contact: id }); S.view = null; }, 'Removed'); },
  notsent() { S.view.asked = null; S.keepScroll = true; render(); },
  copymsg() { copy(S.view.msg ?? fill(script(nextKind(byId(S.view.id))), byId(S.view.id)), 'Message copied'); },
  kitgo() {
    const kit = curKit(), text = kit ? kit.body : script('post');
    const copied = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(text).then(() => true, () => false) : Promise.resolve(false);
    if (!kit || !kit.images.length) return copied.then(ok => toast(ok ? 'Text copied' : 'Press and hold the text to copy it'));
    const K = kitFiles(kit), hand = files => {
      if (navigator.canShare && navigator.canShare({ files })) return navigator.share({ files }).then(() => toast('Text copied. Paste it into your post.'), e => { if (e.name !== 'AbortError') { saveFiles(files); toast('Text copied. Pictures saved to your downloads.'); } });
      saveFiles(files); toast('Text copied. Pictures saved to your downloads.');
    };
    if (K.ready) return hand(K.ready);                       /* pictures already fetched: stays inside the tap */
    toast('Getting the pictures…'); K.job.then(hand, e => toast('Text copied, but ' + e.message + '. Try again.'));
  },
  copyinv() { copy(involved(), 'Link copied'); },
  copylink(el) { const l = (S.links || []).find(x => x.key === el.dataset.key); if (l) copy(l.url, 'Link copied'); },
  lsave() { run(async () => { await API.rpc('staff_save_link', { p: { label: F('lklabel'), url: F('lkurl'), kind: F('lkkind') || 'site' } }); ['lklabel', 'lkurl', 'lkkind'].forEach(k => delete S.form[k]); S.keepScroll = true; }, 'Link added. Supporters see it in My toolkit.'); },
  copyjoin() { copy(location.origin + '/?join=' + S.me.link_code, 'Link copied'); },
  post() { run(async () => { const r = await API.rpc('submit_post', { p_platform: F('splat'), p_url: String(F('surl')).trim() }); if (r.result === 'already') throw new Error('You already saved that post'); delete S.form.surl; }, 'Post saved'); },
  saveme() { run(() => API.rpc('update_profile', { p: { preferred_name: S.form.mpref ?? S.me.preferred_name, phone: S.form.mphone ?? S.me.phone, team: S.form.mteam ?? (S.teams.find(x => x.id === S.me.team_id) || {}).name ?? '' } }).then(() => { delete S.form.mpref; delete S.form.mphone; delete S.form.mteam; }), 'Saved'); },
  ksave() {
    const title = String(F('ktitle')).trim(), body = String(F('kbody')).trim(), files = S.kitPick || [];
    if (!title || !body) return toast('Give the template a name and a caption');
    if (files.length > 10) return toast('Up to 10 pictures');
    if (files.some(f => f.size > 8388608 || !/^image\/(jpeg|png|webp)$/.test(f.type))) return toast('Pictures must be JPG, PNG or WebP, under 8 MB each');
    run(async () => {
      const paths = [];
      for (const f of files) { const path = 'kits/' + crypto.randomUUID().replace(/-/g, '').slice(0, 20) + '.' + ({ 'image/png': 'png', 'image/webp': 'webp' }[f.type] || 'jpg'); await API.upload(path, f); paths.push(path); }
      await API.rpc('staff_save_kit', { p: { title, body, images: paths } });
      delete S.form.ktitle; delete S.form.kbody; S.kitPick = null;
    }, 'Template published');
  },
  kedit(el) { const k = S.kits.find(x => x.id === el.dataset.id); if (!k) return; S.kitEdit = k.id; S.form.etitle = k.title; S.form.ebody = k.body; S.keepScroll = true; render(); },
  kcancel() { S.kitEdit = null; S.keepScroll = true; render(); },
  kupdate() {
    const title = String(F('etitle')).trim(), body = String(F('ebody')).trim(), id = S.kitEdit;
    if (!title || !body) return toast('Give the template a name and a caption');
    run(async () => { await API.rpc('staff_save_kit', { p: { id, title, body } }); S.kitEdit = null; S.keepScroll = true; }, 'Saved');
  },
  vsearch() { API.rpc('staff_voter_search', { p_q: F('vq') }).then(r => { S.vres = r; S.keepScroll = true; render(); }, e => toast(e.message)); },
  hub() { S.vres = null; S.view = { v: 'hub', sec: 'over' }; S.hub = null; render(); loadHub().then(render, e => { toast(e.message); S.view = null; render(); }); },
  hadd() {
    const welcome = mailOn() && S.form.hwelcome !== false;
    run(async () => { await API.rpc('staff_add_supporter', { p_email: F('hemail'), p_first: F('hfirst'), p_last: F('hlast'), p_team: F('hteam') || null, p_welcome: welcome }); ['hemail', 'hfirst', 'hlast', 'hteam', 'hwelcome'].forEach(k => delete S.form[k]); },
      welcome ? 'Added. A welcome email is on its way to them.' : 'Added. They can sign in with that email.');
  },
  pedit(el) {
    const p = ((S.hub || {}).people || []).find(x => x.id === el.dataset.id); if (!p) return;
    S.pEdit = p.id; S.pDel = null; ['first', 'last', 'email', 'team', 'role', 'voter'].forEach(k => delete S.form['pe_' + k]); S.keepScroll = true; render();
  },
  pcancel() { S.pEdit = null; S.pDel = null; S.keepScroll = true; render(); },
  papprove(el) {
    const p = ((S.hub || {}).people || []).find(x => x.id === el.dataset.id); if (!p) return;
    run(async () => { await saveVoter(p, 'vs_' + p.id); await API.rpc('staff_set_status', { p_supporter: p.id, p_status: 'approved' }); delete S.form['vs_' + p.id]; S.keepScroll = true; },
      mailOn() ? 'Approved. They are being emailed how to sign in.' : 'Approved. Email is not connected, so let them know.');
  },
  pdecl(el) { S.pDecl = el.dataset.id; S.keepScroll = true; render(); },
  pdeclno() { S.pDecl = null; S.keepScroll = true; render(); },
  pdeclyes(el) {
    const p = ((S.hub || {}).people || []).find(x => x.id === el.dataset.id); if (!p) return;
    run(async () => { await saveVoter(p, 'vs_' + p.id); await API.rpc('staff_set_status', { p_supporter: p.id, p_status: 'removed' }); S.pDecl = null; S.keepScroll = true; }, mailOn() ? 'Declined. They are being emailed.' : 'Declined.');
  },
  rsave() { run(async () => { await API.rpc('staff_set_rules', { p: String(S.form.rulestx !== undefined ? S.form.rulestx : '').split('\n') }); delete S.form.rulestx; S.keepScroll = true; }, 'Rules saved'); },
  psave() {
    const p = ((S.hub || {}).people || []).find(x => x.id === S.pEdit); if (!p) return;
    const self = p.id === S.me.id, V = (k, d) => S.form['pe_' + k] !== undefined ? S.form['pe_' + k] : d;
    const q = { first_name: V('first', p.first_name), last_name: V('last', p.last_name), team: V('team', (S.teams.find(t => t.id === p.team_id) || {}).name || '') };
    if (!self) q.email = V('email', p.email);
    if (!self && S.me.role === 'admin') q.role = V('role', p.role);
    run(async () => { await API.rpc('staff_update_supporter', { p_supporter: p.id, p: q }); await saveVoter(p, 'pe_voter'); S.pEdit = null; S.keepScroll = true; }, 'Saved');
  },
  pwelcome() { S.keepScroll = true; run(() => API.rpc('staff_send_welcome', { p_supporter: S.pEdit }), 'A welcome email is on its way to them.'); },
  pdel() { S.pDel = S.pEdit; S.keepScroll = true; render(); },
  pdelno() { S.pDel = null; S.keepScroll = true; render(); },
  pdelyes() { run(async () => { await API.rpc('staff_delete_supporter', { p_supporter: S.pEdit }); S.pEdit = null; S.pDel = null; S.keepScroll = true; }, 'Deleted'); },
  nsave() {
    if (!F('ntitle')) return toast('Give it a title');
    run(async () => {
      const tell = String(F('nnotify') || '').trim(), id = await API.rpc('staff_save_action', { p: { title: F('ntitle'), kind: F('nkind') || 'mg', inperson: !!F('ninp'), starts_at: F('nstart') ? new Date(F('nstart')).toISOString() : null, place: F('nplace'), area: F('narea'), what: F('nwhat'), points_rsvp: +(F('nrsvp') || 5), points_attend: +(F('natt') || 30), is_assignment: !!F('nasg'), published: true } });
      if (tell) await API.rpc('staff_set_notify', { p: { action: id, email: tell } }); ['ntitle', 'nstart', 'nplace', 'narea', 'nwhat', 'ninp', 'nasg', 'nnotify'].forEach(k => delete S.form[k]); S.addOpen = false;
    }, 'Published');
  },
  tournext() { S.tour = Math.min(GUIDE.length - 1, S.tour + 1); S.keepScroll = true; render(); },
  tourend() { guideSave(S.tour); S.tour = null; S.tourClosed = true; S.keepScroll = true; render(); },
  tourdone() { guideSave('done'); S.tour = null; S.keepScroll = true; render(); },
  tour() { let v = ''; try { v = localStorage.getItem('tb_tour') || ''; } catch (e) {} S.tour = /^\d+$/.test(v) && +v < GUIDE.length - 1 ? +v : 0; S.tourAt = -1; S.view = null; render(); },
  host() { run(() => API.rpc('offer_host'), 'The campaign has been told'); },
  calon() { const u = String(F('calurl')).trim(); if (!u) return toast('Paste the link first'); run(async () => { await API.rpc('staff_add_calendar', { p_url: u, p_label: F('calname'), p_email: F('calemail') }); ['calurl', 'calname', 'calemail'].forEach(k => delete S.form[k]); S.calAdd = false; }, 'Calendar connected'); },
  calsync() { run(() => API.rpc('staff_sync_calendar'), 'Checked the calendars'); },
  nset() {
    run(async () => {
      const C = (S.hub || {}).cal || {}, M = C.mail || {};
      await API.rpc('staff_set_notify', { p: { email: String(S.form.nemail !== undefined ? S.form.nemail : (C.notify || '')).trim() } });
      await API.rpc('staff_set_notify', { p: { from: String(S.form.nfrom !== undefined ? S.form.nfrom : (M.from || '')).trim() } });
      delete S.form.nemail; delete S.form.nfrom;
    }, 'Saved');
  },
  ntest() { run(() => API.rpc('staff_test_notify'), r => { const m = (r || {}).mail || {}; return m.failed ? 'The test could not be sent. The reason is shown below.' : 'Test sent to ' + (r.notify || 'the campaign') + '. Check that inbox.'; }); },
  aedit(el) { const a = S.actions.find(x => x.id === el.dataset.id); if (!a) return; S.actEdit = a.id;
    Object.assign(S.form, { e_title: a.title, e_start: localInput(a.starts_at), e_place: a.place || '', e_kind: a.kind, e_area: a.area || '', e_what: a.what || '', e_link: a.link || '', e_rsvp: String(a.points_rsvp), e_att: String(a.points_attend), e_inp: a.inperson, e_asg: a.is_assignment, e_full: a.is_full, e_notify: (((S.hub || {}).cal || {}).per_action || {})[a.id] || '' });
    S.keepScroll = true; render(); },
  acancel() { S.actEdit = null; S.keepScroll = true; render(); },
  asavepub() { ACT.asave(null, true); },
  asave(el, pub) {
    const a = S.actions.find(x => x.id === S.actEdit); if (!a) return; const E = k => F('e_' + k), link = String(E('link') || '').trim();
    if (link && !/^https:\/\/\S+$/.test(link)) return toast('The link must start with https://');
    const p = { id: a.id, kind: E('kind'), area: E('area'), what: E('what'), link: link || null, points_rsvp: +(E('rsvp') || 0), points_attend: +(E('att') || 0), inperson: !!E('inp'), is_assignment: !!E('asg'), is_full: !!E('full') };
    if (!a.cal_uid) { if (!String(E('title') || '').trim()) return toast('Give it a title'); Object.assign(p, { title: E('title'), place: E('place'), starts_at: E('start') ? new Date(E('start')).toISOString() : null }); }
    if (pub) p.published = true;
    const was = (((S.hub || {}).cal || {}).per_action || {})[a.id] || '', now = String(E('notify') || '').trim();
    run(async () => { await API.rpc('staff_save_action', { p }); if (now !== was) await API.rpc('staff_set_notify', { p: { action: a.id, email: now } }); S.actEdit = null; S.keepScroll = true; }, pub ? 'Saved and published' : 'Saved');
  },
  /* bulk upload */
  bulkall() { S.view.rows.forEach(r => r.on = !!(r.res && (r.res.registered || r.res.maybe))); S.keepScroll = true; render(); },
  bulknone() { S.view.rows.forEach(r => r.on = false); S.keepScroll = true; render(); },
  bulkadd() {
    const pick = S.view.rows.filter(r => r.on);
    run(async () => { const r = await API.rpc('add_contacts', { p: pick.slice(0, 300).map(x => ({ first: x.first, last: x.last, phone: x.phone, email: x.email, source: 'phone' })) }); S.view = null; S.tab = 'base'; return r; },
      r => `${r.added} added${r.skipped ? ', ' + r.skipped + ' already in your base' : ''}`);
  },
  /* text several */
  qstart() { const V = S.view, ids = sendPicked(V).map(c => c.id); if (!ids.length) return; V.queue = ids; V.at = 0; V.sent = 0; V.text = V.text ?? script('hello'); render(); },
  qnext() { const V = S.view, id = V.queue[V.at]; run(async () => { const r = await API.rpc('log_outreach', { p_contacts: [id], p_channel: 'text', p_kind: 'hello' }); if (r[0] && r[0].result === 'sent') V.sent = (V.sent || 0) + 1; V.at++; }); },
  qnextopen() { ACT.qnext(); },      /* the link itself opens the next person's text; this records the one just sent */
  selshown() { const V = S.view; sendShown(V).forEach(c => { if (c.phone) V.sel[c.id] = true; }); S.keepScroll = true; render(); },
  selnone() { S.view.sel = {}; S.keepScroll = true; render(); },
  tagsel() {
    const V = S.view, ids = sendPicked(V).map(c => c.id), p = {}; if (F('thow')) p.how = F('thow'); if (F('tgrp')) p.grp = F('tgrp');
    if (!ids.length) return toast('Tick the people to label first'); if (!p.how && !p.grp) return toast('Pick a label');
    run(async () => { for (const id of ids) await API.rpc('update_contact', { p_contact: id, p }); delete S.form.thow; delete S.form.tgrp; S.keepScroll = true; }, `Labeled ${ids.length} ${ids.length === 1 ? 'person' : 'people'}`);
  },
  qskip() { S.view.at++; render(); },
  gopen() { setTimeout(() => { if (S.view && S.view.v === 'send') { S.view.groupSent = true; render(); } }, 400); },
  gnot() { S.view.groupSent = false; render(); },
  gsent() { const V = S.view, ids = sendPicked(V).map(c => c.id).slice(0, 50); run(async () => { await API.rpc('log_outreach', { p_contacts: ids, p_channel: 'group', p_kind: 'hello' }); S.view = null; S.tab = 'base'; }, 'Recorded for ' + ids.length + ' people'); }
};

/* a folded form stays as the person left it when the screen redraws */
document.addEventListener('toggle', e => { const t = e.target; if (t && t.id === 'addact') S.addOpen = t.open; if (t && t.id === 'caladd') S.calAdd = t.open; }, true);
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act],[data-caloff],[data-atab],[data-awhen],[data-hostseen],[data-reqseen],[data-bf],[data-lshow],[data-pick],[data-street],[data-home],[data-tab],[data-person],[data-fold],[data-setf],[data-asked],[data-sent],[data-reply],[data-rank],[data-int],[data-sv],[data-issue],[data-want],[data-psec],[data-msec],[data-mode],[data-afilter],[data-rsvp],[data-hsec],[data-status],[data-confirm],[data-publish],[data-kit]');
  if (!el) return; const d = el.dataset, V = S.view, c = V && V.v === 'person' ? byId(V.id) : null;
  const toggle = (arr, v) => arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v];
  if (d.asked) { if (el.tagName !== 'A') e.preventDefault(); if (d.act) ACT[d.act](); setTimeout(() => { if (S.view && S.view.v === 'person') { S.view.asked = d.asked; S.keepScroll = true; render(); } }, el.tagName === 'A' ? 400 : 0); return; }
  if (d.act) { if (el.tagName !== 'A') e.preventDefault(); return ACT[d.act] && ACT[d.act](el); }
  if (d.pick) {
    const m = S.look && S.look.res && S.look.res.matches[+d.pick]; if (!m) return; S.look.sel = m;
    if (m.ref) { lookDone(m, m.ref); S.keepScroll = true; return render(); }
    return lookStep('find_voter_streets', lookArgs(m), r => { if (r.streets.length > 1) Object.assign(S.look, { step: 'streets', streets: r.streets }); else lookHomes(m, null); });
  }
  if (d.street) { const x = S.look.streets[+d.street], m = S.look.sel; if (x.ref) { lookDone(m, x.ref); S.keepScroll = true; return render(); } return lookHomes(m, x.street); }
  if (d.home) { lookDone(S.look.sel, S.look.people[+d.home].ref); S.keepScroll = true; return render(); }
  if (d.tab) { S.tab = d.tab; S.view = null; if (d.tab === 'me') S.meOpen = ''; return render(); }
  if (d.person) { S.view = { v: 'person', id: d.person }; return render(); }
  if (d.fold) { S.fold[d.fold] = !S.fold[d.fold]; S.keepScroll = true; return render(); }
  if (d.setf) { S.form[d.setf] = d.val; S.keepScroll = true; return render(); }
  if (d.sent) return run(async () => { const r = await API.rpc('log_outreach', { p_contacts: [V.id], p_channel: d.sent, p_kind: nextKind(c) }); V.asked = null; V.msg = undefined; if (r[0] && r[0].result !== 'sent') throw new Error('Not recorded: ' + r[0].result.replace('_', ' ')); }, 'Recorded');
  if (d.reply) return run(() => API.rpc('mark_reply', { p_contact: V.id, p_how: d.reply }), 'Recorded');
  if (d.rank) return run(async () => { S.keepScroll = true; if (c.status === 'new') await API.rpc('mark_reply', { p_contact: V.id, p_how: 'text' }); await API.rpc('set_rank', { p_contact: V.id, p_rank: d.rank }); });
  if (d.int) return upd(V.id, { interest: d.int });
  if (d.sv) return upd(V.id, { survey: Object.assign({}, c.survey, { [d.sv]: d.val }) });
  if (d.issue) return upd(V.id, { issues: toggle(c.issues, d.issue) });
  if (d.want) return upd(V.id, { wants: toggle(c.wants, d.want) });
  if (d.psec) { V.open = V.open === d.psec || (!V.open && d.psec === 'went') ? 'none' : d.psec; S.keepScroll = true; return render(); }
  if (d.msec) {
    if (d.msec === 'bulk') return ACT.bulk();
    S.meOpen = S.meOpen === d.msec ? '' : d.msec; S.keepScroll = true; render();
    if (S.meOpen === 'board') Promise.all([API.rpc('leaderboard'), API.rpc('team_board')]).then(([people, teams]) => { S.board = { people, teams }; S.keepScroll = true; render(); }, x => toast(x.message));
    return;
  }
  if (d.mode) { V.mode = d.mode; V.text = undefined; S.keepScroll = true; return render(); }
  if (d.afilter) { S.afilter = d.afilter; return render(); }
  if (d.atab) { S.atab = d.atab; return render(); }
  if (d.caloff) return run(() => API.rpc('staff_remove_calendar', { p_id: +d.caloff }), 'Calendar disconnected');
  if (d.awhen) { S.awhen = d.awhen; return render(); }
  if (d.hostseen) return run(() => API.rpc('staff_host_seen', { p_supporter: d.hostseen }), 'Marked as contacted');
  if (d.lshow) return run(() => { S.keepScroll = true; return API.rpc('staff_save_link', { p: { key: d.lshow, active: d.on === '1' } }); }, 'Saved');
  if (d.reqseen) return run(() => API.rpc('staff_request_seen', { p_id: +d.reqseen }), 'Marked as handled');
  if (d.bf !== undefined) { S.bf = d.bf; return render(); }
  if (d.rsvp) return run(() => API.rpc('rsvp', { p_action: d.rsvp, p_going: d.going === '1' }), d.going === '1' ? 'You are signed up' : 'Cancelled');
  if (d.hsec) { V.sec = d.hsec; return render(); }
  if (d.status) return run(() => { S.keepScroll = true; return API.rpc('staff_set_status', { p_supporter: d.sid, p_status: d.status }); }, d.status === 'removed' ? 'Removed. Their record is kept.' : 'Saved');
  if (d.confirm) return run(() => API.rpc('staff_confirm', { p_action: d.confirm, p_supporter: d.sid, p_attended: d.came === '1' }), 'Saved');
  if (d.kit) return run(() => API.rpc('staff_save_kit', { p: { id: d.kit, active: d.to === '1' } }), 'Saved');
  if (d.publish) return run(() => API.rpc('staff_save_action', { p: { id: d.publish, published: d.to === '1' } }), 'Saved');
});
document.addEventListener('input', e => {
  const el = e.target, d = el.dataset, V = S.view;
  if (d.f) S.form[d.f] = el.type === 'checkbox' ? el.checked : el.value;
  if (d.f === 'afirst' || d.f === 'alast') { delete S.form.ahood; delete S.form.aref; ['#picked', '#looklist', '#streetlist', '#homelist', '#lookres'].forEach(q => { const x = $(q); if (x) x.remove(); }); S.look = null; }
  if (el.id === 'pq') { S.q = el.value; $('#blist').innerHTML = baseList(); }
  if ('msg' in d) { V.msg = el.value; const a = $('#smsbtn'), c = byId(V.id); if (a && c) a.href = smsOne(c.phone, el.value); }
  if ('stext' in d) V.text = el.value;
});
document.addEventListener('change', e => {
  const el = e.target, d = el.dataset, V = S.view;
  if (d.pickhood && el.value) run(() => API.rpc('pick_neighborhood', { p_contact: d.pickhood, p_neighborhood: el.value }));
  if (d.upd) upd(V.id, { [d.upd]: el.value || null });
  if (d.updt) upd(V.id, { [d.updt]: el.value });
  if ('news' in d) upd(V.id, { newsletter_ok: el.checked });
  if ('pet' in d) upd(V.id, { petition: el.checked });
  if (d.sel) { V.sel[d.sel] = el.checked; S.keepScroll = true; render(); }
  if (d.sf) { V[d.sf] = el.value; S.keepScroll = true; render(); }
  if (d.bulk) { V.rows[+d.bulk].on = el.checked; S.keepScroll = true; render(); }
  if (el.id === 'kitfiles') { S.kitPick = [...el.files]; const n = $('#kitpicked'); if (n) n.textContent = S.kitPick.length ? S.kitPick.length + ' chosen' : ''; }
  if (el.id === 'voterfile' && el.files[0]) {
    const rd = new FileReader();
    rd.onload = () => loadVoters(String(rd.result));
    rd.readAsText(el.files[0]);
  }
  if (el.id === 'bulkfile' && el.files[0]) {
    const file = el.files[0], rd = new FileReader();
    rd.onload = async () => {
      const rows = readContacts(String(rd.result), file.name);
      if (!rows.length) { V.err = 'Base Run Go could not find names in that file. Use a .vcf contacts file, or a .csv with First name and Last name columns.'; return render(); }
      try { const res = await API.rpc('check_names', { p: rows.map(r => ({ first: r.first, last: r.last })) }); rows.forEach((r, i) => { r.res = res[i]; r.on = !!(res[i] && (res[i].registered || res[i].maybe)); }); V.rows = rows; V.err = ''; }
      catch (x) { V.err = x.message; }
      render();
    };
    rd.readAsText(file);
  }
});

boot();
