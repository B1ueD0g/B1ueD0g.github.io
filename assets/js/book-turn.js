// One sheet over the original print. At rest the only painted layer is the WebP.
(function () {
  const book = document.querySelector(".home-book");
  if (!book || document.documentElement.classList.contains("wechat-safe")) return;
  const print = book.querySelector("img");
  const button = book.querySelector("button");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  if (!reduce.addEventListener) return;
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Two connected cubic curves trace each edge of the open sheet. Coordinates
  // use the 1080 × 360 print, with the spine fixed from (514,190) to (520,249).
  const right = [
    [[514,190],[550,115],[620,68],[727,96],[851,126],[853,35],[986,56]],
    [[520,249],[565,161],[651,127],[735,154],[839,189],[865,170],[920,102]]
  ];
  const left = [
    [[514,190],[475,97],[404,46],[332,54],[271,59],[229,88],[174,97]],
    [[520,249],[465,160],[420,143],[341,136],[279,131],[254,127],[229,112]]
  ];
  const mix = (a, b, t) => a + (b - a) * t;

  // The bound edge leads the free corner. A small twist along the spine
  // exposes the underside before the outer edge settles on the opposite stack.
  function row(t, v, lift) {
    const spineX = mix(514, 520, v);
    const spineY = mix(190, 249, v);
    const points = right[0].map(([x, y], i) => {
      if (!i) return [spineX, spineY];
      const u = i / 6;
      const curl = Math.sin(t * Math.PI);
      const sweep = t + curl * (.12 - .17 * u) * (1 - curl ** 8);
      const phase = sweep + .158 * curl * (v - .5) * Math.tanh((sweep - .5) * 6);
      const angle = Math.PI * phase;
      const cosine = Math.cos(angle);
      const face = (1 - cosine) / 2;
      const outerX = mix(x, right[1][i][0], v);
      const innerX = mix(left[0][i][0], left[1][i][0], v);
      const radius = mix(outerX - spineX, spineX - innerX, face);
      const restY = mix(mix(y, right[1][i][1], v), mix(left[0][i][1], left[1][i][1], v), face);
      const rise = lift * u * (1 - .18 * v) * Math.sin(angle);
      return [spineX + radius * cosine, spineY + (restY - spineY) * cosine ** 2 - rise];
    });
    // Keep the tangent continuous between the two cubic curves.
    for (let axis = 0; axis < 2; axis++) {
      const slope = (points[4][axis] - points[2][axis]) * .5;
      points[2][axis] = points[3][axis] - slope;
      points[4][axis] = points[3][axis] + slope;
    }
    return points;
  }

  function curve(points) {
    ctx.bezierCurveTo(...points[1], ...points[2], ...points[3]);
    ctx.bezierCurveTo(...points[4], ...points[5], ...points[6]);
  }

  function draw(t, lift) {
    const far = row(t, 0, lift);
    const near = row(t, 1, lift);
    ctx.clearRect(0, -360, 1080, 720);
    ctx.globalAlpha = Math.min(1, t * 12, (1 - t) * 12);
    const paper = ctx.createLinearGradient(517, 220, ...far[6]);
    paper.addColorStop(0, "#97add7");
    paper.addColorStop(.18, "#fcf5e3");
    paper.addColorStop(.48, "#fffbef");
    paper.addColorStop(.8, "#ede2c9");
    paper.addColorStop(1, "#fff9e7");
    ctx.beginPath();
    ctx.moveTo(...far[0]);
    curve(far);
    ctx.lineTo(...near[6]);
    curve(near.reverse());
    ctx.closePath();
    ctx.fillStyle = paper;
    ctx.strokeStyle = "#123e95";
    ctx.lineWidth = 2.2;
    ctx.shadowColor = "rgba(9, 34, 94, .21)";
    ctx.shadowOffsetY = 5;
    ctx.shadowBlur = 9;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.stroke();
    ctx.save();
    ctx.clip();
    // Blue ruling and fine broken lines follow the paper's changing curvature.
    const ink = ctx.createLinearGradient(517, 220, ...far[6]);
    ink.addColorStop(0, "#173c96");
    ink.addColorStop(.66, "#1c479f");
    ink.addColorStop(.88, "rgba(28,71,159,0)");
    for (let i = 1; i < 24; i++) {
      const line = row(t, i / 24, lift);
      const ruled = i % 5 === 0;
      ctx.strokeStyle = ruled ? ink : "rgba(21, 58, 140, .28)";
      ctx.lineWidth = ruled ? 1.8 : .9;
      ctx.setLineDash(ruled ? [] : [1, 7, 3, 13, 1, 8]);
      ctx.lineDashOffset = ruled ? 0 : i * 11;
      ctx.beginPath();
      ctx.moveTo(...line[0]);
      curve(line);
      ctx.stroke();
    }
    ctx.restore();
  }

  let frame = 0;
  let intro = 0;
  let visible = false;
  function stop() {
    cancelAnimationFrame(frame);
    clearTimeout(intro);
    frame = intro = 0;
    canvas.remove();
  }
  function play() {
    if (reduce.matches || document.hidden || frame || !visible || !print.naturalWidth) return;
    clearTimeout(intro);
    const bounds = print.getBoundingClientRect();
    const top = document.querySelector(".header").getBoundingClientRect().bottom;
    // A short, wide window can letterbox the print inside its grid cell.
    const width = Math.min(bounds.width, 3 * bounds.height);
    if (!width || bounds.bottom <= top) return;
    const available = Math.max(0, bounds.top - top - 12) * 1080 / width;
    const lift = Math.min(356, available + 175);
    canvas.width = Math.min(1440, Math.ceil(width * Math.max(2, devicePixelRatio)));
    canvas.height = Math.round(canvas.width * 2 / 3);
    ctx.setTransform(canvas.width / 1080, 0, 0, canvas.height / 720, 0, canvas.height / 2);
    book.appendChild(canvas);
    const started = performance.now();
    function tick(now) {
      const t = Math.min(1, Math.max(0, (now - started) / 1500));
      if (t >= 1 || document.hidden || reduce.matches) return stop();
      draw(.35 * t + .65 * t * t * (3 - 2 * t), lift);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }

  function syncPreference() {
    button.hidden = reduce.matches;
    if (reduce.matches) stop();
  }
  function ready() {
    if (!print.naturalWidth) return;
    syncPreference();
    button.addEventListener("click", play);
    reduce.addEventListener("change", syncPreference);
    document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
    window.addEventListener("pagehide", stop);
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (!visible) stop();
      });
      observer.observe(book);
    } else visible = true;
    if (!reduce.matches && !document.hidden) intro = setTimeout(play, 360);
  }
  if (print.complete) ready();
  else print.addEventListener("load", ready, { once: true });
})();
