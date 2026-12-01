//! Find each kelp blade in the Blender crowns (`--kelp-variety`). A blade is
//! a separate strip whose vertices all carry a distance along it (habitat.wgsl
//! reads it from the vertex alpha, the attachment at zero). Recording the
//! attachment and a number per blade lets the shader drop or shorten single
//! blades per plant, so no two crowns of one mesh share a silhouette.

/// For the vertices `range` of one mesh (its `indices`): per vertex, the
/// attachment of the blade it belongs to (mesh units) and the blade's number
/// counted from 1; zero for stipes, floats and anything not a blade.
pub fn measure(positions: &[[f32; 3]], codes: &[u8], indices: &[u32]) -> Vec<[f32; 4]> {
    let n = positions.len();
    let mut parent: Vec<usize> = (0..n).collect();
    fn find(p: &mut [usize], mut a: usize) -> usize {
        while p[a] != a {
            p[a] = p[p[a]];
            a = p[a];
        }
        a
    }
    for t in indices.chunks_exact(3) {
        let a = find(&mut parent, t[0] as usize);
        for &v in &t[1..] {
            let b = find(&mut parent, v as usize);
            parent[b] = a;
        }
    }
    // Per strip: whether every vertex is coded, the lowest coordinate along
    // it, and the vertices at that coordinate (the attachment edge).
    let mut strips: std::collections::BTreeMap<usize, (bool, u8, [f32; 3], u32, u8)> = Default::default();
    for v in 0..n {
        let root = find(&mut parent, v);
        let along = codes[v] >> 4;
        let entry = strips.entry(root).or_insert((true, u8::MAX, [0.0; 3], 0, 0));
        entry.0 &= codes[v] != 0;
        entry.4 = entry.4.max(along);
        if along < entry.1 {
            *entry = (entry.0, along, positions[v], 1, entry.4);
        } else if along == entry.1 {
            for k in 0..3 {
                entry.2[k] += positions[v][k];
            }
            entry.3 += 1;
        }
    }
    let mut number = std::collections::HashMap::new();
    for (&root, s) in &strips {
        // A blade runs from its attachment (0) to the tip (codes through 15);
        // a mesh without the coding (alpha 255 throughout) has no blades.
        if s.0 && s.1 == 0 && s.4 >= 8 {
            number.insert(root, number.len() as f32 + 1.0);
        }
    }
    (0..n)
        .map(|v| {
            let root = find(&mut parent, v);
            match number.get(&root) {
                Some(&id) => {
                    let s = strips[&root];
                    let c = s.3.max(1) as f32;
                    [s.2[0] / c, s.2[1] / c, s.2[2] / c, id]
                }
                None => [0.0; 4],
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_become_numbered_blades_and_the_stipe_stays_whole() {
        // A stipe (uncoded quad) and two blade strips of three rows each.
        let mut pos = vec![[0.0, 0.0, 0.0], [0.1, 0.0, 0.0], [0.0, 1.0, 0.0], [0.1, 1.0, 0.0]];
        let mut codes = vec![0u8; 4];
        let mut idx = vec![0, 1, 2, 1, 3, 2];
        for (b, dir) in [(1.0f32, 0.0f32), (-1.0, 0.5)].into_iter().enumerate() {
            let base = pos.len() as u32;
            for row in 0..3u8 {
                for side in 0..2u8 {
                    let t = row as f32 / 2.0;
                    pos.push([dir.0 * t + side as f32 * 0.05, 1.0 - 0.2 * t, dir.1 * t + b as f32]);
                    codes.push(((row * 7) << 4) | (side * 14 + 1));
                }
            }
            for row in 0..2u32 {
                let a = base + row * 2;
                idx.extend([a, a + 1, a + 2, a + 1, a + 3, a + 2]);
            }
        }
        let blades = measure(&pos, &codes, &idx);
        assert!(blades[..4].iter().all(|b| *b == [0.0; 4]));
        let ids: std::collections::BTreeSet<u32> = blades[4..].iter().map(|b| b[3] as u32).collect();
        assert_eq!(ids, [1, 2].into_iter().collect());
        // The attachment is the middle of the row at zero along the blade.
        assert!((blades[4][0] - 0.025).abs() < 1e-6 && (blades[4][1] - 1.0).abs() < 1e-6);
        assert_eq!(blades[4], blades[9]);
        // Opaque pigment (alpha 255 everywhere) is not a blade coding.
        assert!(measure(&pos, &vec![255; pos.len()], &idx).iter().all(|b| *b == [0.0; 4]));
    }
}
