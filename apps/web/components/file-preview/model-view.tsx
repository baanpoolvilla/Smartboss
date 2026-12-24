"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";

import { extOfName, previewApi } from "@/lib/doc-preview";
import { useCommonTx } from "@/lib/area-tx/common";

/**
 * ดูไฟล์ 3D ในหน้าดูไฟล์ — three.js โหลดเฉพาะตอนเปิดไฟล์ 3D (ไม่เพิ่มขนาดแอปหน้าอื่น)
 * ลากหมุน · ล้อเมาส์/สองนิ้วซูม · คลิกขวา/สองนิ้วลากเลื่อน
 * .gltf ที่แยกไฟล์ .bin/รูปไว้ข้างนอก กับไฟล์บีบอัด Draco แสดงไม่ได้ → onFail
 */
type State = { s: "loading" } | { s: "ok" } | { s: "fail" };

export function ModelView({ url, onFail }: { url: string; onFail: () => void }) {
  const tx = useCommonTx();
  const box = useRef<HTMLDivElement>(null);
  const resetRef = useRef<() => void>(() => {});
  const [state, setState] = useState<State>({ s: "loading" });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let live = true;
    let cleanup = () => {};

    (async () => {
      try {
        const [THREE, { OrbitControls }, res] = await Promise.all([
          import("three"),
          import("three/examples/jsm/controls/OrbitControls.js"),
          fetch(previewApi(url, "raw")),
        ]);
        if (!res.ok) throw new Error(String(res.status));
        const buf = await res.arrayBuffer();
        if (!live) return;
        const ext = extOfName(url.split(/[?#]/)[0] ?? "");
        const text = () => new TextDecoder().decode(buf);
        const solid = () => new THREE.MeshStandardMaterial({ color: 0xb8c4cc, metalness: 0.1, roughness: 0.65, side: THREE.DoubleSide });

        let object: import("three").Object3D;
        if (ext === "stl") {
          const { STLLoader } = await import("three/examples/jsm/loaders/STLLoader.js");
          const g = new STLLoader().parse(buf);
          g.computeVertexNormals();
          const hasColor = !!g.getAttribute("color");
          object = new THREE.Mesh(g, hasColor ? new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }) : solid());
        } else if (ext === "ply") {
          const { PLYLoader } = await import("three/examples/jsm/loaders/PLYLoader.js");
          const g = new PLYLoader().parse(buf);
          const hasColor = !!g.getAttribute("color");
          // ไม่มีหน้า (face) = จุดสแกน (point cloud)
          if (g.index) g.computeVertexNormals();
          object = g.index
            ? new THREE.Mesh(g, hasColor ? new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }) : solid())
            : new THREE.Points(g, new THREE.PointsMaterial({ size: 0.01, vertexColors: hasColor }));
        } else if (ext === "obj") {
          const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js");
          object = new OBJLoader().parse(text());
          // .obj ไม่มีไฟล์ .mtl มาด้วย → ใช้สีเทาเดียวกันทั้งชิ้น
          object.traverse((o) => {
            if ((o as import("three").Mesh).isMesh) (o as import("three").Mesh).material = solid();
          });
        } else if (ext === "glb" || ext === "gltf") {
          const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
          const gltf = await new GLTFLoader().parseAsync(buf, "");
          object = gltf.scene;
        } else if (ext === "fbx") {
          const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");
          object = new FBXLoader().parse(buf, "");
        } else if (ext === "3mf") {
          const { ThreeMFLoader } = await import("three/examples/jsm/loaders/3MFLoader.js");
          object = new ThreeMFLoader().parse(buf);
        } else if (ext === "dae") {
          const { ColladaLoader } = await import("three/examples/jsm/loaders/ColladaLoader.js");
          const dae = new ColladaLoader().parse(text(), "");
          if (!dae) throw new Error("dae");
          object = dae.scene;
        } else throw new Error("ext");
        if (!live) return;

        // วางชิ้นงานกลางจอ ขนาดพอดี
        const bounds = new THREE.Box3().setFromObject(object);
        if (bounds.isEmpty()) throw new Error("empty");
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        const radius = Math.max(size.x, size.y, size.z) || 1;
        object.position.sub(center);
        if (object instanceof THREE.Points) (object.material as import("three").PointsMaterial).size = radius / 300;

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x1f2326);
        scene.add(object);
        scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.2));
        const sun = new THREE.DirectionalLight(0xffffff, 2.2);
        sun.position.set(1, 2, 1.5).multiplyScalar(radius * 2);
        scene.add(sun);
        const grid = new THREE.GridHelper(radius * 2, 20, 0x555b60, 0x3a3f44);
        grid.position.y = -size.y / 2;
        scene.add(grid);

        const camera = new THREE.PerspectiveCamera(45, 1, radius / 1000, radius * 100);
        // ระยะกล้องให้เห็นทั้งชิ้นพอดี — จอแคบ (มือถือ) ใช้มุมกว้างแนวนอนซึ่งแคบกว่า
        const sphere = bounds.getBoundingSphere(new THREE.Sphere()).radius || radius;
        const dir = new THREE.Vector3(1.1, 0.7, 1.4).normalize();
        const home = new THREE.Vector3();
        const placeHome = (aspect: number) => {
          const vFov = THREE.MathUtils.degToRad(camera.fov);
          const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
          const dist = (sphere / Math.sin(Math.min(vFov, hFov) / 2)) * 1.05;
          home.copy(dir).multiplyScalar(dist);
        };
        let homed = false;

        const renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.domElement.style.display = "block";
        renderer.domElement.style.touchAction = "none";
        el.appendChild(renderer.domElement);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.target.set(0, 0, 0);
        resetRef.current = () => {
          camera.position.copy(home);
          controls.target.set(0, 0, 0);
          controls.update();
        };

        const fit = () => {
          const w = el.clientWidth || 1;
          const h = el.clientHeight || 1;
          renderer.setSize(w, h, false);
          renderer.domElement.style.width = `${w}px`;
          renderer.domElement.style.height = `${h}px`;
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          placeHome(camera.aspect);
          if (!homed) {
            homed = true;
            camera.position.copy(home);
          }
        };
        fit();
        const ro = new ResizeObserver(fit);
        ro.observe(el);

        let raf = 0;
        const loop = () => {
          raf = requestAnimationFrame(loop);
          controls.update();
          renderer.render(scene, camera);
        };
        loop();
        setState({ s: "ok" });

        cleanup = () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          controls.dispose();
          scene.traverse((o) => {
            const m = o as import("three").Mesh;
            m.geometry?.dispose();
            const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
            mats.forEach((x) => x.dispose());
          });
          renderer.dispose();
          renderer.domElement.remove();
        };
      } catch {
        if (live) {
          setState({ s: "fail" });
          onFail();
        }
      }
    })();

    return () => {
      live = false;
      cleanup();
    };
    // onFail เปลี่ยนทุกรอบเรนเดอร์ได้ ไม่ต้องโหลดใหม่
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  return (
    <div className="relative h-full w-full" data-testid="file-preview-model">
      <div ref={box} className="absolute inset-0" />
      {state.s === "loading" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-white">
          <Loader2 className="h-7 w-7 animate-spin" />
          <p className="mt-3 text-sm">{tx.raw("k132")}</p>
        </div>
      )}
      {state.s === "ok" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <p className="rounded-full bg-black/55 px-3 py-1.5 text-xs text-white" data-testid="file-preview-model-ready">{tx.raw("k133")}</p>
          <button
            type="button"
            onClick={() => resetRef.current()}
            className="pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-semibold text-neutral-900"
          >
            <RotateCcw className="h-3.5 w-3.5" />{tx.raw("k134")}</button>
        </div>
      )}
    </div>
  );
}
