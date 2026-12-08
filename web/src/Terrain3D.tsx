import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { CaseBundle } from "./types";
export default function Terrain3D({ bundle: b }: { bundle: CaseBundle }) {
  const el = useRef<HTMLDivElement>(null);
  const [exaggeration, setExaggeration] = useState(3),
    [error, setError] = useState("");
  useEffect(() => {
    if (!el.current) return;
    const host = el.current;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setError(
        "WebGL unavailable. The 2D map and all calculations remain available.",
      );
      return;
    }
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#e8eae5");
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 20000);
    const g = b.grid,
      step = Math.max(1, Math.ceil(Math.max(g.rows, g.cols) / 140)),
      rows = Math.ceil(g.rows / step),
      cols = Math.ceil(g.cols / step),
      width = g.cols * g.dx,
      depth = g.rows * g.dy;
    const vals = g.elevation.flat().filter((x): x is number => x !== null),
      min = vals.reduce((a, v) => Math.min(a, v), Infinity),
      max = vals.reduce((a, v) => Math.max(a, v), -Infinity);
    const positions: number[] = [],
      colors: number[] = [],
      indices: number[] = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const y =
          g.elevation[Math.min(g.rows - 1, r * step)][
            Math.min(g.cols - 1, c * step)
          ] ?? min;
        positions.push(
          c * step * g.dx - width / 2,
          (y - min) * exaggeration,
          r * step * g.dy - depth / 2,
        );
        const t = (y - min) / (max - min || 1),
          color = new THREE.Color().setRGB(
            0.48 + 0.2 * t,
            0.54 + 0.16 * t,
            0.4 + 0.15 * t,
          );
        colors.push(color.r, color.g, color.b);
      }
    for (let r = 0; r < rows - 1; r++)
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        indices.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
      }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geom.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    const material = new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    scene.add(new THREE.Mesh(geom, material));
    const xy = (p: number[]) => {
      const c = Math.max(
          0,
          Math.min(g.cols - 1, Math.floor((p[0] - g.x0) / g.dx)),
        ),
        r = Math.max(0, Math.min(g.rows - 1, Math.floor((g.y0 - p[1]) / g.dy)));
      return new THREE.Vector3(
        p[0] - g.x0 - width / 2,
        ((g.elevation[r][c] ?? min) - min) * exaggeration + 5,
        g.y0 - p[1] - depth / 2,
      );
    };
    const lineGeom = new THREE.BufferGeometry().setFromPoints(
        b.alignment.map(xy),
      ),
      lineMat = new THREE.LineBasicMaterial({ color: "#202821" });
    scene.add(new THREE.Line(lineGeom, lineMat));
    scene.add(new THREE.HemisphereLight("#ffffff", "#656b5a", 1));
    const sun = new THREE.DirectionalLight("#ffffff", 1.2);
    sun.position.set(-width, width, depth);
    scene.add(sun);
    const size = Math.max(width, depth);
    camera.position.set(size * 0.65, size * 0.65, size * 0.8);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, ((max - min) * exaggeration) / 2, 0);
    controls.enableDamping = true;
    controls.update();
    host.appendChild(renderer.domElement);
    const resize = () => {
      const w = host.clientWidth,
        h = host.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    let id = 0;
    const animate = () => {
      id = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();
    return () => {
      cancelAnimationFrame(id);
      ro.disconnect();
      controls.dispose();
      geom.dispose();
      material.dispose();
      lineGeom.dispose();
      lineMat.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [b, exaggeration]);
  return (
    <div>
      <label>
        Vertical exaggeration{" "}
        <select
          value={exaggeration}
          onChange={(e) => setExaggeration(Number(e.target.value))}
        >
          <option value={1}>1× true scale</option>
          <option value={3}>3×</option>
          <option value={5}>5×</option>
        </select>
      </label>
      <div
        className="terrain3d"
        ref={el}
        aria-label="Interactive 3D terrain model"
      >
        {error && <p role="alert">{error}</p>}
      </div>
      <p className="muted">
        Drag to orbit; wheel to zoom. Terrain sampled for display only.
        Elevation and area calculations use the processing grid.
      </p>
    </div>
  );
}
