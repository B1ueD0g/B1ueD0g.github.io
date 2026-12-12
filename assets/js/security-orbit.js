(function () {
  const orbit = document.getElementById("security-orbit");
  if (!orbit) return;

  const field = orbit.querySelector("[data-security-orbit]");
  const modes = Array.from(orbit.querySelectorAll("[data-orbit-mode]"));
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const compact = window.matchMedia("(pointer: coarse), (max-width: 1000px)");
  const view = document.getElementById("disclosure-view");
  let preferList = null;
  let rotatingView = false;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const fullTurn = Math.PI * 2;
  const cloudPoints = new Map(Array.from(field.querySelectorAll("[data-orbit-panel]"), panel => {
    const links = Array.from(panel.querySelectorAll("[data-disclosure-id]"));
    const points = links.map((link, index) => {
      const y = 1 - 2 * (index + 0.5) / links.length;
      const ring = Math.sqrt(1 - y * y);
      return {
        link,
        x: ring * Math.cos(index * goldenAngle),
        y,
        z: ring * Math.sin(index * goldenAngle)
      };
    });
    return [panel.dataset.orbitPanel, points];
  }));
  let points = cloudPoints.get(modes.find(mode => mode.checked).dataset.orbitMode);
  let angle = 0.55;
  let pitch = -0.2;
  let radius = 0;
  let frameId = 0;
  let lastFrame = 0;
  let inView = false;
  let hovered = false;
  let keyboardFocus = false;
  let drag = null;
  let suppressClick = false;

  function render() {
    if (!rotatingView) return;
    const sine = Math.sin(angle);
    const cosine = Math.cos(angle);
    const pitchSine = Math.sin(pitch);
    const pitchCosine = Math.cos(pitch);
    for (const point of points) {
      const x = point.x * cosine - point.z * sine;
      const z = point.x * sine + point.z * cosine;
      const y = point.y * pitchCosine - z * pitchSine;
      const depth = (point.y * pitchSine + z * pitchCosine + 1) / 2;
      const scale = 0.68 + depth * 0.40;
      point.link.style.setProperty("--orbit-position", `translate3d(${(x * radius).toFixed(2)}px,${(y * radius).toFixed(2)}px,0) translate(-50%,-50%) scale(${scale.toFixed(3)})`);
      point.link.style.setProperty("--orbit-opacity", (0.13 + 0.87 * depth ** 1.65).toFixed(3));
      point.link.style.setProperty("--orbit-depth", Math.round(depth * 100));
      point.link.style.setProperty("--orbit-hit", depth > 0.25 ? "auto" : "none");
    }
  }

  function measure() {
    if (!rotatingView) return;
    const width = field.clientWidth;
    radius = Math.max(0, Math.min(width * 0.36, (width - 132) / 2, field.clientHeight * 0.39));
    field.style.setProperty("--orbit-diameter", `${radius * 2}px`);
    render();
  }

  function tick(time) {
    if (!lastFrame) lastFrame = time;
    const elapsed = time - lastFrame;
    if (elapsed >= 26) {
      angle = (angle + Math.min(elapsed, 68) * 0.00015) % fullTurn;
      render();
      lastFrame = time;
    }
    frameId = window.requestAnimationFrame(tick);
  }

  function syncMotion() {
    const animate = inView && !hovered && !keyboardFocus && !drag && rotatingView && !document.hidden;
    if (animate && !frameId) {
      lastFrame = 0;
      frameId = window.requestAnimationFrame(tick);
    } else if (!animate && frameId) {
      window.cancelAnimationFrame(frameId);
      frameId = 0;
    }
  }

  function syncPreference() {
    rotatingView = !motion.matches && !(preferList ?? compact.matches);
    field.toggleAttribute("data-orbit-ready", rotatingView);
    if (!rotatingView) {
      drag = null;
      suppressClick = false;
      delete field.dataset.orbitDragging;
    }
    if (view) {
      view.hidden = motion.matches;
      view.textContent = rotatingView ? "切换到列表" : "切换到球形视图";
    }
    measure();
    syncMotion();
  }

  view?.addEventListener("click", () => {
    preferList = rotatingView;
    syncPreference();
  });
  compact.addEventListener("change", syncPreference);

  for (const mode of modes) {
    mode.addEventListener("change", () => {
      if (!mode.checked) return;
      points = cloudPoints.get(mode.dataset.orbitMode);
      render();
    });
  }

  field.addEventListener("pointerenter", event => {
    hovered = event.pointerType !== "touch";
    syncMotion();
  });
  field.addEventListener("pointerleave", () => {
    hovered = false;
    syncMotion();
  });
  field.addEventListener("focusin", event => {
    keyboardFocus = event.target.matches(":focus-visible");
    syncMotion();
  });
  field.addEventListener("focusout", () => {
    keyboardFocus = false;
    syncMotion();
  });

  field.addEventListener("pointerdown", event => {
    if (!rotatingView || !event.isPrimary || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, angle, pitch, moved: false };
    suppressClick = false;
    syncMotion();
  });

  window.addEventListener("pointermove", event => {
    if (!drag || drag.id !== event.pointerId || motion.matches) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 6) return;
      drag.moved = true;
      field.setPointerCapture(event.pointerId);
      field.dataset.orbitDragging = "";
    }
    angle = (drag.angle + dx * 0.009) % fullTurn;
    pitch = Math.max(-1.15, Math.min(1.15, drag.pitch + dy * 0.008));
    field.style.setProperty("--orbit-tilt", `${-18 + (pitch + 0.2) * 35}deg`);
    render();
  }, { passive: true });

  function endDrag(event) {
    if (!drag || drag.id !== event.pointerId) return;
    suppressClick = drag.moved;
    drag = null;
    delete field.dataset.orbitDragging;
    syncMotion();
  }

  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
  field.addEventListener("lostpointercapture", event => {
    if (event.target === field) endDrag(event);
  });
  field.addEventListener("click", event => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  if ("ResizeObserver" in window) {
    new ResizeObserver(measure).observe(field);
  } else {
    window.addEventListener("resize", measure, { passive: true });
  }
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      syncMotion();
    }, { threshold: 0.15 }).observe(field);
  }

  motion.addEventListener("change", syncPreference);
  document.addEventListener("visibilitychange", syncMotion);
  syncPreference();
})();
