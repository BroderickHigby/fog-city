// Every component is transformed into a coloured static mesh, so an installed
// work takes a single draw call irrespective of its number of folds or welds.
import * as T from 'three';

const vec = (p) => new T.Vector3(...p);

export class SculptureKit {
  constructor(detail = true) {
    this.T = T;
    this.detail = detail;
    this.positions = [];
    this.normals = [];
    this.colors = [];
    this.indices = [];
  }

  write(g, color, matrix = new T.Matrix4()) {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const nmat = new T.Matrix3().getNormalMatrix(matrix);
    const positions = g.getAttribute('position'),
      normals = g.getAttribute('normal');
    const v = new T.Vector3(),
      n = new T.Vector3(),
      rgb = new T.Color(color);
    const base = this.positions.length / 3;
    for (let i = 0; i < positions.count; i++) {
      v.fromBufferAttribute(positions, i).applyMatrix4(matrix);
      n.fromBufferAttribute(normals, i).applyNormalMatrix(nmat);
      this.positions.push(v.x, v.y, v.z);
      this.normals.push(n.x, n.y, n.z);
      this.colors.push(rgb.r, rgb.g, rgb.b);
    }
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) this.indices.push(base + g.index.getX(i));
    } else {
      for (let i = 0; i < positions.count; i++) this.indices.push(base + i);
    }
    g.dispose();
  }

  add(g, color, center = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1]) {
    const q = new T.Quaternion().setFromEuler(new T.Euler(...rotation));
    this.write(g, color, new T.Matrix4().compose(vec(center), q, vec(scale)));
  }

  ellipsoid(center, radii, color, rotation = [0, 0, 0]) {
    const tiny = Math.max(...radii) < 0.045;
    this.add(
      new T.SphereGeometry(1, tiny ? 7 : this.detail ? 20 : 10, tiny ? 4 : this.detail ? 12 : 6),
      color,
      center,
      rotation,
      radii,
    );
  }

  box(center, dimensions, color, rotation = [0, 0, 0]) {
    this.add(new T.BoxGeometry(...dimensions), color, center, rotation);
  }

  rod(from, to, radius, color, endRadius = radius) {
    const a = vec(from),
      b = vec(to),
      dir = b.clone().sub(a);
    if (dir.lengthSq() < 1e-12) return;
    const geometry = new T.CylinderGeometry(endRadius, radius, dir.length(), this.detail ? 10 : 6);
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
    this.write(geometry, color, new T.Matrix4().compose(a.lerp(b, 0.5), q, new T.Vector3(1, 1, 1)));
  }

  tube(points, radius, color, closed = false) {
    if (points.length === 2) {
      this.rod(points[0], points[1], radius, color);
      return;
    }
    const curve = new T.CatmullRomCurve3(points.map(vec), closed);
    this.add(
      new T.TubeGeometry(curve, points.length * (this.detail ? 4 : 2), radius, this.detail ? 8 : 5, closed),
      color,
    );
  }

  panel(points, color) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(points.flat(), 3));
    const indices = [];
    for (let i = 1; i < points.length - 1; i++) indices.push(0, i, i + 1);
    g.setIndex(indices);
    this.add(g, color);
  }

  finish() {
    const g = new T.BufferGeometry();
    for (const [name, array] of [
      ['position', this.positions],
      ['color', this.colors],
      ['normal', this.normals],
    ]) {
      g.setAttribute(name, new T.Float32BufferAttribute(array, 3));
    }
    g.setIndex(this.indices);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
