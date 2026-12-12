(() => {
  "use strict";
  const root = document.querySelector(".dog-not-found"), engine = globalThis.BlueDogTrail;
  if (!root || !engine) return;
  const ids = ["board", "controls", "player", "drawing", "hop", "burst", "status", "start", "shuffle", "next", "result", "result-heading", "result-link", "tiles", "items", "mailbox", "count", "score", "best", "budget", "level", "modes", "fallback", "skip", "map", "archive", "route", "hint", "bonus", "tail"];
  const nodes = Object.fromEntries(ids.map(id => [id, document.getElementById("dog-" + id)]));
  if (ids.some(id => !nodes[id])) return;
  const directions = [...root.querySelectorAll("[data-dog-move]")];
  const modeButtons = [...root.querySelectorAll("[data-dog-mode]")];
  const scoreStars = [...root.querySelectorAll("[data-score-star]")];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const storageKey = "bluedog-trail-best-v2", best = { free: 0, challenge: 0 };
  const namespace = "http://www.w3.org/2000/svg";
  const keys = { ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", ArrowLeft: "left", w: "up", d: "right", s: "down", a: "left" };
  let archive, map, state, mode = "free", level = 1, ready = true, seedCount = 0;
  let travel = 0;
  const animations = new Set();
  const stopTravel = () => {
    clearTimeout(travel);
    travel = 0;
    nodes.route.replaceChildren();
  };
  const cancelMotion = (keepStars = false) => {
    animations.forEach(animation => {
      if (keepStars && scoreStars.includes(animation.effect.target)) return;
      animation.cancel();
      animations.delete(animation);
    });
  };
  const play = (element, frames, duration, delay = 0) => {
    if (reduced.matches || document.hidden || !element.animate) return;
    const animation = element.animate(frames, { duration, delay, easing: "ease-out", fill: "backwards" });
    animations.add(animation);
    animation.onfinish = animation.oncancel = () => animations.delete(animation);
  };
  const fail = () => {
    stopTravel(); cancelMotion();
    nodes.controls.hidden = true; nodes.modes.hidden = true; nodes.next.hidden = true;
    nodes.fallback.hidden = false; root.classList.remove("is-playable");
    directions.forEach(button => { button.disabled = true; });
    nodes.status.textContent = "小狗先休息一下，你仍可搜索文章，或沿着下面的文章继续走。";
  };
  const safely = action => (...args) => { try { action(...args); } catch (_) { fail(); } };
  const article = () => archive[Math.floor(Math.random() * archive.length)];
  const cellKey = location => location[0] + "," + location[1];
  const coordinates = location => [map.originX + location[0] * map.stepX, map.originY + location[1] * map.stepY];
  const transform = location => "translate(" + coordinates(location).join(" ") + ")";
  const svg = (tag, attributes = {}, children = []) => {
    const element = document.createElementNS(namespace, tag);
    Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, String(value)));
    children.forEach(child => element.appendChild(child));
    return element;
  };
  const newSeed = () => {
    seedCount++;
    const entropy = new Uint32Array(2);
    try { globalThis.crypto.getRandomValues(entropy); }
    catch (_) { entropy[0] = Math.floor(Math.random() * 4294967296); entropy[1] = Date.now() >>> 0; }
    return entropy[0].toString(36) + "-" + entropy[1].toString(36) + "-" + seedCount;
  };
  const layout = value => JSON.stringify([value.walls, value.start, value.mailbox, value.stars, value.bone, value.portals]);
  const makeMap = () => {
    const previous = map && layout(map);
    for (let attempt = 0; attempt < 4; attempt++) {
      const candidate = engine.createMap(newSeed(), { level, mode });
      if (layout(candidate) !== previous) { map = candidate; return; }
    }
    throw new Error("Could not create a different island");
  };
  const readBest = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved && typeof saved === "object") ["free", "challenge"].forEach(name => {
        if (Number.isSafeInteger(saved[name]) && saved[name] >= 0) best[name] = saved[name];
      });
    } catch (_) { /* The current session still keeps its best score. */ }
  };
  const saveBest = () => {
    if (state.score <= best[mode]) return;
    best[mode] = state.score;
    try { localStorage.setItem(storageKey, JSON.stringify(best)); } catch (_) { /* Session fallback. */ }
  };

  const stamp = (name, location, attrs = {}) => svg("use", { href: "#parcel-" + name, transform: transform(location), ...attrs });
  const drawMap = () => {
    const walls = new Set(map.walls), tiles = [];
    for (let y = 0; y < map.rows; y++) for (let x = 0; x < map.columns; x++) {
      const location = [x, y];
      tiles.push(stamp(walls.has(cellKey(location)) ? "bush" : "tile", location));
    }
    nodes.tiles.replaceChildren(...tiles);
    const items = map.stars.map(location => stamp("star", location, { "data-fragment": cellKey(location) }));
    items.push(stamp("bone", map.bone, { "data-bone": cellKey(map.bone) }));
    map.portals.forEach((location, index) => {
      const label = svg("text", { class: "dog-portal-label", y: 6 });
      label.textContent = index === 0 ? "A" : "B";
      items.push(svg("g", { "data-portal": cellKey(location), transform: transform(location) }, [
        svg("use", { href: "#parcel-portal" }), label
      ]));
    });
    nodes.items.replaceChildren(...items);
    nodes.mailbox.setAttribute("transform", transform(map.mailbox));
    nodes.map.textContent = JSON.stringify(map);
  };

  const render = () => {
    const phase = ready ? "ready" : state.phase;
    nodes.player.setAttribute("transform", transform([state.x, state.y]));
    Object.assign(nodes.board.dataset, { x: String(state.x), y: String(state.y), found: String(state.collected.length),
      moves: String(state.moves), mode, phase, state: phase, score: String(state.score),
      remaining: state.remaining === null ? "" : String(state.remaining), portalJumps: String(state.portalJumps) });
    nodes.count.textContent = state.collected.length + " / 3";
    nodes.score.textContent = String(state.score); nodes.best.textContent = String(best[mode]);
    nodes.budget.textContent = mode === "challenge" ? "余 " + state.remaining + " 步" : "已走 " + state.moves + " 步";
    nodes.bonus.textContent = mode === "challenge" ? "+50 分 / +3 步" : "奖励 50 分";
    nodes.level.textContent = String(level);
    scoreStars.forEach((star, index) => star.classList.toggle("is-found", index < state.collected.length));
    nodes.items.querySelectorAll("[data-fragment]").forEach(item => {
      item.toggleAttribute("hidden", state.collected.includes(item.dataset.fragment));
    });
    const bone = nodes.items.querySelector("[data-bone]");
    if (bone) bone.toggleAttribute("hidden", state.boneCollected);
    nodes.mailbox.classList.toggle("is-ready", state.collected.length === 3);
    directions.forEach(button => { button.disabled = phase !== "playing"; });
    modeButtons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.dogMode === mode)));
    nodes.next.hidden = phase !== "won";
    nodes.hint.disabled = phase === "won" || phase === "lost";
    nodes.start.textContent = ready ? "开始寻宝 →" : phase === "playing" ? "重新开始 ↺" : "再来一次 ↺";
    nodes.board.setAttribute("aria-label", "小岛地图。点击格子或用方向键、W A S D 移动。集齐三颗星送到蓝色信箱。紫门互通，骨头加分。当前第 " + (state.y + 1) + " 行，第 " + (state.x + 1) + " 列。");
  };

  // State changes synchronously. The moving layer interpolates back from the previous tile.
  const animate = events => {
    cancelMotion(true);
    if (reduced.matches || document.hidden) return;
    const find = type => events.find(event => event.type === type);
    const walk = find("walk"), jump = find("portal"), star = find("star");
    if (!walk) {
      play(nodes.hop, [{ transform: "translateX(-3px)" }, { transform: "translateX(3px)" }, { transform: "none" }], 125);
      return;
    }
    const [x, y] = coordinates([state.x, state.y]);
    const offset = (at, rise = 0) => {
      const [cx, cy] = coordinates(at);
      return "translate(" + (cx - x) + "px," + (cy - y - rise) + "px)";
    };
    const mid = walk.from.map((v, i) => (v + walk.to[i]) / 2);
    const steps = [{ transform: offset(walk.from) }, { transform: offset(mid, 10), opacity: 1, offset: jump ? .25 : .46 }];
    if (jump) steps.push({ transform: offset(walk.to), opacity: 0, offset: .5 },
                         { transform: "translateY(-12px)", opacity: 0, offset: .52 });
    steps.push({ transform: "translateY(0)", opacity: 1 });
    play(nodes.hop, steps, jump ? 275 : 165);
    play(nodes.tail, [{ transform: "rotate(-22deg)" }, { transform: "rotate(28deg)" }, { transform: "none" }], 190);
    if (star || jump || find("bone") || find("win")) {
      nodes.burst.setAttribute("transform", transform([state.x, state.y]));
      nodes.burst.setAttribute("stroke", jump ? "#b166ff" : "#ffab24");
      play(nodes.burst, [{ opacity: 0, scale: .55 }, { opacity: 1, scale: .88, offset: .3 },
        { opacity: 0, scale: 1.4 }], 305, jump ? 170 : 105);
    }
    if (star || find("win")) {
      const target = star ? scoreStars[star.count - 1] : document.getElementById("dog-letter");
      const slot = target.getBoundingClientRect(), board = nodes.board.getBoundingClientRect();
      const dx = board.left + x * board.width / 640 - slot.left - slot.width / 2;
      const dy = board.top + y * board.height / 400 - slot.top - slot.height / 2;
      play(target, [
        { transform: "translate(" + dx + "px," + dy + "px) scale(1.65)" },
        { transform: "translate(" + dx * .65 + "px," + (dy * .8 - 35) + "px) scale(1.4) rotate(" + (star ? 42 : -18) + "deg)", offset: .42 },
        { transform: "none" }
      ], star ? 310 : 410, 80);
    }
  };
  const startIsland = (fresh, message) => {
    stopTravel(); cancelMotion();
    if (fresh) { makeMap(); drawMap(); }
    state = engine.createState(map, mode); ready = false;
    nodes.drawing.setAttribute("transform", "scale(1 1)");
    nodes.result.hidden = true;
    render(); nodes.status.textContent = message || "出发！先收集三颗星，再去蓝色信箱。";
    nodes.board.focus({ preventScroll: true });
  };
  const announce = events => {
    const contains = name => events.some(event => event.type === name);
    if (contains("win")) return "投递成功！本岛得分 " + state.score + "，你有一封新来信。";
    if (contains("lose")) return "步数用完了。可以重新开始，或换张地图。";
    if (contains("star")) return state.collected.length === 3 ? "三颗星集齐了！去蓝色信箱投递吧。" : "捡到一颗星，+100 分。还差 " + (3 - state.collected.length) + " 颗。";
    if (contains("bone")) return mode === "challenge" ? "捡到骨头，+50 分，额外获得 3 步。" : "捡到骨头，+50 分！";
    if (contains("portal")) return "穿过紫门，到达另一端。";
    if (contains("mailbox-needs-stars")) return "信箱还差 " + (3 - state.collected.length) + " 颗星。";
    if (contains("blocked")) return "这里走不通，换个方向吧。";
    return state.collected.length === 3 ? "星星已集齐，去蓝色信箱投递吧。" : "还差 " + (3 - state.collected.length) + " 颗星。紫色的 A、B 两扇门相通。";
  };
  const move = direction => {
    if (ready || state.phase !== "playing" || document.hidden) return;
    const outcome = engine.step(map, state, direction);
    state = outcome.state;
    if (outcome.moved && (direction === "left" || direction === "right")) nodes.drawing.setAttribute("transform", direction === "left" ? "scale(-1 1)" : "scale(1 1)");
    saveBest(); render(); nodes.status.textContent = announce(outcome.events);
    if (state.phase !== "playing") {
      stopTravel();
      const next = article();
      nodes["result-link"].href = next.url; nodes["result-link"].textContent = next.title + " ↗";
      nodes["result-heading"].textContent = state.phase === "won" ? "投递成功 · 你有一封新来信" : "步数用完了 · 读篇文章歇一歇";
      nodes.result.hidden = false;
    }
    animate(outcome.events);
  };
  // Draw only the tiles a player will enter. A portal breaks the trail at its exit.
  const markRoute = steps => {
    let cursor = state;
    const marks = [];
    for (const direction of steps) {
      const outcome = engine.step(map, cursor, direction);
      if (!outcome.moved) break;
      const [x, y] = coordinates(outcome.events[0].to);
      marks.push(svg("circle", { cx: x, cy: y, r: 4.5, fill: "#1857c4", stroke: "#fff", "stroke-width": 1.6 }));
      cursor = outcome.state;
    }
    if (marks.length) {
      const last = marks[marks.length - 1];
      marks.push(svg("rect", { x: +last.getAttribute("cx") - 30, y: +last.getAttribute("cy") - 23, width: 60, height: 45,
        rx: 12, stroke: "var(--blue)", "stroke-width": 3.5, fill: "none" }));
    }
    nodes.route.replaceChildren(...marks);
  };
  const hint = () => {
    if (state.phase !== "playing") return;
    stopTravel();
    const route = engine.hintRoute(map, state);
    if (!route || !route.length) {
      nodes.status.textContent = "剩下的步数不够投递了，试试重新开始。";
      return;
    }
    markRoute(route.slice(0, 1));
    const label = { up: "上 ↑", right: "右 →", down: "下 ↓", left: "左 ←" };
    nodes.status.textContent = "试试向" + label[route[0]] + " 走一步。";
    nodes.board.focus({ preventScroll: true });
  };
  const pointAt = event => {
    const box = nodes.board.getBoundingClientRect();
    const x = Math.round(((event.clientX - box.left) * 640 / box.width - map.originX) / map.stepX);
    const y = Math.round(((event.clientY - box.top) * 400 / box.height - map.originY) / map.stepY);
    return x < 0 || x >= map.columns || y < 0 || y >= map.rows ? null : [x, y];
  };
  const walkTo = event => {
    if (state.phase !== "playing" || document.hidden) return;
    const target = pointAt(event);
    if (!target) return;
    stopTravel();
    const steps = engine.routeTo(map, state, target);
    if (!steps) { nodes.status.textContent = "这里走不通，试试旁边的地砖。"; return; }
    if (ready) startIsland(false);
    nodes.board.focus({ preventScroll: true });
    if (!steps.length) return;
    const advance = safely(() => {
      if (state.phase !== "playing" || document.hidden) return stopTravel();
      move(steps.shift());
      if (state.phase !== "playing" || !steps.length) return stopTravel();
      markRoute(steps);
      travel = setTimeout(advance, reduced.matches ? 95 : 235);
    });
    advance();
  };
  const manual = direction => {
    stopTravel();
    if (ready) startIsland(false);
    move(direction);
  };
  const keyboard = event => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.target.closest("input,textarea,select,[contenteditable]")) return;
    if (event.key === "Escape") { stopTravel(); return; }
    const direction = keys[event.key] || keys[event.key.toLowerCase()];
    if (!direction || state.phase !== "playing") return;
    event.preventDefault(); manual(direction);
  };
  try {
    archive = JSON.parse(nodes.archive.textContent).filter(post => post && typeof post.url === "string" && post.url.startsWith("/posts/") && typeof post.title === "string");
    if (!archive.length) return;
    readBest(); makeMap(); drawMap(); state = engine.createState(map, mode); render();
    nodes.board.addEventListener("keydown", safely(keyboard));
    nodes.controls.addEventListener("keydown", safely(keyboard));
    nodes.board.addEventListener("click", safely(walkTo));
    nodes.hint.addEventListener("click", safely(hint));
    nodes.start.addEventListener("click", safely(() => startIsland(false)));
    nodes.shuffle.addEventListener("click", safely(() => startIsland(true, "新地图，出发！集齐三颗星后去蓝色信箱。")));
    nodes.next.addEventListener("click", safely(() => {
      if (state.phase !== "won") return;
      level++; startIsland(true, "来到第 " + level + " 座小岛，开始新的寻宝吧！");
    }));
    modeButtons.forEach(button => button.addEventListener("click", safely(() => {
      const selected = button.dataset.dogMode;
      if (selected !== "free" && selected !== "challenge") return;
      mode = selected; level = 1;
      startIsland(true, mode === "challenge" ? "限步投递，捡到骨头可以多走 3 步。" : "不限步数。收齐三颗星后去蓝色信箱。");
    })));
    directions.forEach(button => button.addEventListener("click", safely(() => manual(button.dataset.dogMove))));
    nodes.skip.addEventListener("click", safely(event => { event.currentTarget.href = article().url; }));
    if (reduced.addEventListener) reduced.addEventListener("change", () => { if (reduced.matches) { stopTravel(); cancelMotion(); } });
    document.addEventListener("visibilitychange", () => { if (document.hidden) { stopTravel(); cancelMotion(); } });
    window.addEventListener("pagehide", () => { stopTravel(); cancelMotion(); });
    nodes.controls.hidden = false; nodes.modes.hidden = false; nodes.fallback.hidden = true;
    nodes.status.textContent = "点星星出发，集齐三颗后送到蓝色信箱。";
    root.classList.add("is-playable");
  } catch (_) { fail(); }
})();
