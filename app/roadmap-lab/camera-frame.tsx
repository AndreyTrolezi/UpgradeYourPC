import { useLayoutEffect, type ComponentRef, type RefObject } from "react";
import { useThree } from "@react-three/fiber";
import type { OrbitControls } from "@react-three/drei";
import type { Box3, Mesh } from "three";
import type { Point3 } from "./scene-layout";
import type { VisualPart } from "./visual-mode-rules";

export type ViewRequest = { direction: Point3; focus?: VisualPart };

export function CameraFrame({ controls, view, strength, gpuId, isolated }: {
  controls: RefObject<ComponentRef<typeof OrbitControls> | null>;
  view: ViewRequest;
  strength: number;
  gpuId?: string;
  isolated?: VisualPart;
}) {
  const { scene, camera, size } = useThree();
  useLayoutEffect(() => {
    const orbit = controls.current;
    if (!orbit || !("fov" in camera) || !size.width || !size.height) return;

    // Measure mounted meshes only. The floor, guides and helper lines must not
    // change the frame. Separate boxes avoid empty space in the exploded view.
    scene.updateMatrixWorld(true);
    const boxes: Box3[] = [];
    const part = isolated ?? view.focus;
    scene.traverseVisible(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      const id = mesh.userData.part ?? mesh.parent?.userData.part;
      if (!id || (part && part !== id)) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox?.clone().applyMatrix4(mesh.matrixWorld);
      if (box && !box.isEmpty()) boxes.push(box);
    });
    if (!boxes.length) return;
    const bounds = boxes[0].clone();
    for (const box of boxes) bounds.union(box);

    const center = bounds.getCenter(camera.position.clone());
    const back = camera.position.clone().set(...view.direction).normalize();
    const right = camera.up.clone().cross(back).normalize();
    const up = back.clone().cross(right);
    const vertical = Math.tan(camera.fov * Math.PI / 360) * .88;
    const horizontal = vertical * size.width / size.height;
    let distance = 0;
    const offset = center.clone();
    for (const { min, max } of boxes) {
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
        offset.set(x, y, z).sub(center);
        // Solve the perspective frustum constraints for every corner.
        distance = Math.max(distance, offset.dot(back) + Math.max(
          Math.abs(offset.dot(right)) / horizontal, Math.abs(offset.dot(up)) / vertical,
        ));
      }
    }
    orbit.minDistance = Math.max(.35, distance * .28);
    orbit.maxDistance = Math.max(40, distance * 2);
    orbit.target.copy(center);
    camera.position.copy(center).addScaledVector(back, distance);
    orbit.update();
  }, [camera, controls, scene, size.width, size.height, view, strength, gpuId, isolated]);
  return null;
}
