(function () {
  "use strict";

  const THREE_URL = "https://esm.sh/three@0.170.0";
  const LOAD_TIMEOUT_MS = 2500;
  const LAND_DURATION_MS = 950;

  // Face mapping (6 faces, 2 per value: 0, 1, 2)
  // +Y: 0, -Y: 0, +X: 1, -X: 1, +Z: 2, -Z: 2
  const TARGET_ROTATIONS = {
    0: { x: Math.PI / 2, y: 0 },      // +Y faces camera (+Z)
    1: { x: 0, y: -Math.PI / 2 },     // +X faces camera (+Z)
    2: { x: 0, y: 0 },                // +Z faces camera (+Z)
  };

  let threePromise = null;

  function loadThree() {
    if (threePromise) return threePromise;
    threePromise = new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error("Three.js load timeout"));
        }
      }, LOAD_TIMEOUT_MS);

      import(THREE_URL)
        .then((mod) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(mod);
          }
        })
        .catch((err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(err);
          }
        });
    });
    return threePromise;
  }

  function makePipSvg(val) {
    if (val === 0) {
      return `<svg viewBox="0 0 100 100" class="dice-pips" aria-hidden="true">
        <circle cx="50" cy="50" r="22" fill="none" stroke="currentColor" stroke-width="8" stroke-dasharray="10 8" opacity="0.35"/>
        <text x="50" y="61" text-anchor="middle" font-size="38" font-weight="800" fill="currentColor" font-family="ui-monospace, monospace">0</text>
      </svg>`;
    }
    if (val === 1) {
      return `<svg viewBox="0 0 100 100" class="dice-pips" aria-hidden="true">
        <circle cx="50" cy="50" r="13" fill="currentColor"/>
      </svg>`;
    }
    return `<svg viewBox="0 0 100 100" class="dice-pips" aria-hidden="true">
      <circle cx="30" cy="30" r="12" fill="currentColor"/>
      <circle cx="70" cy="70" r="12" fill="currentColor"/>
    </svg>`;
  }

  function makeFaceCanvas(val) {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");

    // Dark ivory / slate tabletop die face
    const bg = val === 2 ? "#f4c82d" : "#fafafa";
    const fg = val === 2 ? "#09090b" : "#111114";
    const border = val === 2 ? "#ca9a08" : "#d4d4d8";

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = border;
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, size - 14, size - 14);

    // Subtle inner bevel
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, size - 36, size - 36);

    ctx.fillStyle = fg;
    if (val === 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(17,17,20,0.22)";
      ctx.lineWidth = 10;
      ctx.setLineDash([18, 14]);
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, 64, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.font = "800 96px ui-monospace, SFMono-Regular, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("0", size / 2, size / 2 + 4);
    } else if (val === 1) {
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, 32, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(size * 0.3, size * 0.3, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(size * 0.7, size * 0.7, 28, 0, Math.PI * 2);
      ctx.fill();
    }
    return canvas;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function normValue(v) {
    if (v === 0 || v === 1 || v === 2) return v;
    return null;
  }

  function createCssFallback(container, opts) {
    let reducedMotion = Boolean(opts.reducedMotion);
    let destroyed = false;
    let rafId = null;
    let spinning = false;
    let currentRot = { x: -24, y: 28 };
    let landingResolve = null;

    container.classList.add("dice-stage", "dice-mode-css");
    container.innerHTML = `
      <div class="dice-scene">
        <div class="dice-cube">
          <div class="dice-face face-front" data-val="2">${makePipSvg(2)}</div>
          <div class="dice-face face-back" data-val="2">${makePipSvg(2)}</div>
          <div class="dice-face face-right" data-val="1">${makePipSvg(1)}</div>
          <div class="dice-face face-left" data-val="1">${makePipSvg(1)}</div>
          <div class="dice-face face-top" data-val="0">${makePipSvg(0)}</div>
          <div class="dice-face face-bottom" data-val="0">${makePipSvg(0)}</div>
        </div>
        <div class="dice-shadow"></div>
      </div>
    `;

    const cube = container.querySelector(".dice-cube");

    function applyTransform(xDeg, yDeg, liftPx = 0) {
      if (!cube) return;
      cube.style.transform = `translateY(${-liftPx}px) rotateX(${xDeg}deg) rotateY(${yDeg}deg)`;
    }

    function targetDegFor(val) {
      if (val === 0) return { x: -90, y: 0 };
      if (val === 1) return { x: 0, y: -90 };
      return { x: 0, y: 0 };
    }

    function setStatic(value) {
      spinning = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;
      container.classList.remove("is-rolling");
      const v = normValue(value);
      const t = v === null ? { x: -24, y: 28 } : targetDegFor(v);
      currentRot = { ...t };
      applyTransform(t.x, t.y, 0);
      if (v !== null) container.dataset.value = String(v);
      else delete container.dataset.value;
    }

    function startSpin() {
      if (destroyed) return;
      if (reducedMotion) {
        container.classList.add("is-rolling");
        return;
      }
      if (rafId) cancelAnimationFrame(rafId);
      spinning = true;
      container.classList.add("is-rolling");
      let last = performance.now();
      const tick = (now) => {
        if (destroyed || !spinning) return;
        const dt = Math.min(50, now - last) / 1000;
        last = now;
        currentRot.x += dt * 420;
        currentRot.y += dt * 540;
        applyTransform(currentRot.x, currentRot.y, 18 + Math.sin(now / 90) * 6);
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    }

    function landOn(value) {
      const v = normValue(value) ?? 0;
      if (destroyed) return Promise.resolve();
      if (reducedMotion) {
        setStatic(v);
        return Promise.resolve();
      }
      spinning = false;
      if (rafId) cancelAnimationFrame(rafId);
      const startRot = { ...currentRot };
      const baseTarget = targetDegFor(v);
      const endX = Math.ceil((startRot.x + 360) / 360) * 360 + baseTarget.x;
      const endY = Math.ceil((startRot.y + 360) / 360) * 360 + baseTarget.y;
      const t0 = performance.now();

      return new Promise((resolve) => {
        landingResolve = resolve;
        const tick = (now) => {
          if (destroyed) {
            resolve();
            return;
          }
          const p = Math.min(1, (now - t0) / LAND_DURATION_MS);
          const e = easeOutCubic(p);
          const x = startRot.x + (endX - startRot.x) * e;
          const y = startRot.y + (endY - startRot.y) * e;
          const bounce = Math.sin(p * Math.PI) * 24 * (1 - p * 0.45);
          applyTransform(x, y, bounce);
          currentRot = { x, y };
          if (p < 1) {
            rafId = requestAnimationFrame(tick);
          } else {
            rafId = null;
            container.classList.remove("is-rolling");
            container.dataset.value = String(v);
            landingResolve = null;
            resolve();
          }
        };
        rafId = requestAnimationFrame(tick);
      });
    }

    function destroy() {
      destroyed = true;
      spinning = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;
      if (landingResolve) landingResolve();
      container.classList.remove("is-rolling", "dice-mode-css");
    }

    setStatic(opts.value ?? null);
    return { startSpin, landOn, setStatic, destroy };
  }

  function mount(container, opts = {}) {
    if (!container) {
      return { startSpin() {}, landOn: () => Promise.resolve(), setStatic() {}, destroy() {} };
    }
    const reducedMotion = Boolean(
      opts.reducedMotion ?? (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    );

    // Always start immediately with CSS 3D fallback so UI is instant
    let activeImpl = createCssFallback(container, { ...opts, reducedMotion });
    let destroyed = false;
    let isSpinning = false;
    let currentValue = normValue(opts.value ?? null);

    // If reduced motion, keep lightweight CSS 3D static representation
    if (reducedMotion) {
      return {
        startSpin() { activeImpl.startSpin(); },
        landOn(v) { currentValue = normValue(v) ?? 0; return activeImpl.landOn(currentValue); },
        setStatic(v) { currentValue = normValue(v); activeImpl.setStatic(currentValue); },
        destroy() { destroyed = true; activeImpl.destroy(); },
      };
    }

    // Attempt lazy WebGL Three.js upgrade in background
    loadThree()
      .then((THREE) => {
        if (destroyed || isSpinning) return;
        let renderer;
        try {
          renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
        } catch {
          return;
        }
        const width = container.clientWidth || 220;
        const height = container.clientHeight || 170;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height);
        renderer.outputColorSpace = THREE.SRGBColorSpace;

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
        camera.position.set(0, 0.55, 5.2);
        camera.lookAt(0, 0, 0);

        scene.add(new THREE.AmbientLight(0xffffff, 0.85));
        const keyLight = new THREE.DirectionalLight(0xffffff, 0.9);
        keyLight.position.set(4, 6, 5);
        scene.add(keyLight);
        const rimLight = new THREE.DirectionalLight(0xf4c82d, 0.35);
        rimLight.position.set(-4, 2, -2);
        scene.add(rimLight);

        const tex0 = new THREE.CanvasTexture(makeFaceCanvas(0));
        const tex1 = new THREE.CanvasTexture(makeFaceCanvas(1));
        const tex2 = new THREE.CanvasTexture(makeFaceCanvas(2));
        [tex0, tex1, tex2].forEach((t) => { t.colorSpace = THREE.SRGBColorSpace; });

        // Order: +X, -X, +Y, -Y, +Z, -Z
        const materials = [
          new THREE.MeshStandardMaterial({ map: tex1, roughness: 0.28, metalness: 0.05 }),
          new THREE.MeshStandardMaterial({ map: tex1, roughness: 0.28, metalness: 0.05 }),
          new THREE.MeshStandardMaterial({ map: tex0, roughness: 0.28, metalness: 0.05 }),
          new THREE.MeshStandardMaterial({ map: tex0, roughness: 0.28, metalness: 0.05 }),
          new THREE.MeshStandardMaterial({ map: tex2, roughness: 0.28, metalness: 0.05 }),
          new THREE.MeshStandardMaterial({ map: tex2, roughness: 0.28, metalness: 0.05 }),
        ];

        const geometry = new THREE.BoxGeometry(1.72, 1.72, 1.72);
        const cube = new THREE.Mesh(geometry, materials);
        scene.add(cube);

        // Swap out CSS fallback for Three.js canvas
        activeImpl.destroy();
        container.innerHTML = "";
        container.classList.add("dice-stage", "dice-mode-three");
        renderer.domElement.className = "dice-canvas";
        container.appendChild(renderer.domElement);

        let rafId = null;
        let spinning = false;
        let landingResolve = null;

        function renderFrame() {
          renderer.render(scene, camera);
        }

        function resize() {
          const w = container.clientWidth || 220;
          const h = container.clientHeight || 170;
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
          renderFrame();
        }

        const onResize = () => { if (!destroyed) resize(); };
        window.addEventListener("resize", onResize);

        function setStatic(value) {
          spinning = false;
          isSpinning = false;
          if (rafId) cancelAnimationFrame(rafId);
          rafId = null;
          container.classList.remove("is-rolling");
          const v = normValue(value);
          currentValue = v;
          if (v === null) {
            cube.rotation.set(0.42, 0.56, 0.08);
            delete container.dataset.value;
          } else {
            const t = TARGET_ROTATIONS[v];
            cube.rotation.set(t.x, t.y, 0);
            container.dataset.value = String(v);
          }
          cube.position.y = 0;
          renderFrame();
        }

        function startSpin() {
          if (destroyed) return;
          if (rafId) cancelAnimationFrame(rafId);
          spinning = true;
          isSpinning = true;
          container.classList.add("is-rolling");
          let last = performance.now();
          const tick = (now) => {
            if (destroyed || !spinning) return;
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            cube.rotation.x += dt * 7.8;
            cube.rotation.y += dt * 9.6;
            cube.rotation.z += dt * 2.4;
            cube.position.y = 0.25 + Math.sin(now / 90) * 0.14;
            renderFrame();
            rafId = requestAnimationFrame(tick);
          };
          rafId = requestAnimationFrame(tick);
        }

        function landOn(value) {
          const v = normValue(value) ?? 0;
          currentValue = v;
          if (destroyed) return Promise.resolve();
          spinning = false;
          if (rafId) cancelAnimationFrame(rafId);

          const startX = cube.rotation.x;
          const startY = cube.rotation.y;
          const startZ = cube.rotation.z;
          const target = TARGET_ROTATIONS[v];
          const twoPi = Math.PI * 2;
          const endX = Math.ceil((startX + twoPi) / twoPi) * twoPi + target.x;
          const endY = Math.ceil((startY + twoPi) / twoPi) * twoPi + target.y;
          const endZ = Math.round(startZ / twoPi) * twoPi;
          const t0 = performance.now();

          return new Promise((resolve) => {
            landingResolve = resolve;
            const tick = (now) => {
              if (destroyed) {
                resolve();
                return;
              }
              const p = Math.min(1, (now - t0) / LAND_DURATION_MS);
              const e = easeOutCubic(p);
              cube.rotation.x = startX + (endX - startX) * e;
              cube.rotation.y = startY + (endY - startY) * e;
              cube.rotation.z = startZ + (endZ - startZ) * e;
              cube.position.y = Math.sin(p * Math.PI) * 0.42 * (1 - p * 0.4);
              renderFrame();
              if (p < 1) {
                rafId = requestAnimationFrame(tick);
              } else {
                rafId = null;
                isSpinning = false;
                container.classList.remove("is-rolling");
                container.dataset.value = String(v);
                cube.position.y = 0;
                landingResolve = null;
                renderFrame();
                resolve();
              }
            };
            rafId = requestAnimationFrame(tick);
          });
        }

        function destroy() {
          destroyed = true;
          spinning = false;
          isSpinning = false;
          window.removeEventListener("resize", onResize);
          if (rafId) cancelAnimationFrame(rafId);
          rafId = null;
          if (landingResolve) landingResolve();
          geometry.dispose();
          materials.forEach((m) => { m.map?.dispose(); m.dispose(); });
          renderer.dispose();
          container.classList.remove("is-rolling", "dice-mode-three");
        }

        setStatic(currentValue);
        activeImpl = { startSpin, landOn, setStatic, destroy };
      })
      .catch(() => {
        // Keep CSS 3D fallback silently
      });

    return {
      startSpin() {
        isSpinning = true;
        activeImpl.startSpin();
      },
      landOn(value) {
        currentValue = normValue(value) ?? 0;
        return activeImpl.landOn(currentValue).finally(() => {
          isSpinning = false;
        });
      },
      setStatic(value) {
        isSpinning = false;
        currentValue = normValue(value);
        activeImpl.setStatic(currentValue);
      },
      destroy() {
        destroyed = true;
        isSpinning = false;
        activeImpl.destroy();
      },
    };
  }

  window.TrintinhaDice = { mount };
})();
