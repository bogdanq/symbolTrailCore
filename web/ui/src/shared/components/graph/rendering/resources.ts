import {
  Color,
  SRGBColorSpace,
  type InstancedMesh,
  type Material,
} from "three";

export function srgb(red: number, green: number, blue: number): Color {
  return new Color().setRGB(
    red / 255,
    green / 255,
    blue / 255,
    SRGBColorSpace,
  );
}

function disposeMaterial(material: Material | Material[]): void {
  if (Array.isArray(material)) {
    for (const item of material) {
      item.dispose();
    }

    return;
  }

  material.dispose();
}

export function disposeInstance(mesh: InstancedMesh): void {
  mesh.removeFromParent();
  mesh.dispose();
  mesh.geometry.dispose();
  mesh.instanceMatrix.dispose();

  if (mesh.instanceColor) {
    mesh.instanceColor.dispose();
  }

  disposeMaterial(mesh.material);
}
