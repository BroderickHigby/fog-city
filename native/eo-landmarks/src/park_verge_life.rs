//! Inferred small life on dry, open ground beside mapped Golden Gate Park paths.
//! Survey inputs describe the habitat. They do not locate individual plants or birds.
use crate::park_ground_cover::GroundCoverField;
use crate::park_margins::Margins;
use crate::vegetation::{Kind, Plant, TIP_NONE, hash};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Form {
    BentGrass,
    Daisy,
    Plantain,
    Clover,
    Paper,
    Cup,
    Cock,
    Hen,
}

pub const FORMS: [Form; 8] = [
    Form::BentGrass,
    Form::Daisy,
    Form::Plantain,
    Form::Clover,
    Form::Paper,
    Form::Cup,
    Form::Cock,
    Form::Hen,
];

impl Form {
    pub fn is_plant(self) -> bool {
        matches!(
            self,
            Self::BentGrass | Self::Daisy | Self::Plantain | Self::Clover
        )
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::BentGrass => "grass tussocks",
            Self::Daisy => "English daisy patches",
            Self::Plantain => "broadleaf plantains",
            Self::Clover => "white clover patches",
            Self::Paper => "folded paper scraps",
            Self::Cup => "discarded paper cups",
            Self::Cock => "male Brewer's blackbirds",
            Self::Hen => "female Brewer's blackbirds",
        }
    }
}

pub fn place(
    margins: &Margins,
    cover: &GroundCoverField,
    ground: &dyn Fn(f64, f64) -> f64,
    dry: &dyn Fn(f64, f64) -> bool,
    mut emit: impl FnMut(Plant),
) -> [usize; FORMS.len()] {
    let mut counts = [0; FORMS.len()];
    for (i, pixel) in margins.rgba.chunks_exact(4).enumerate() {
        // About half a metre to three metres beyond a mapped edge. Reject banks
        // and the separately encoded upper running surface.
        if !(151..255).contains(&pixel[0]) || pixel[1] != 255 || pixel[3] != 255 {
            continue;
        }
        let (u, v) = (
            (i % margins.width as usize) as i64,
            (i / margins.width as usize) as i64,
        );
        let r = |k| hash(u, v, k);
        let mown = pixel[2] == 0;
        let colony = hash(u / 6, v / 6, 9312);
        let choice = r(9313);
        let form = if choice < 0.0003 && pixel[0] < 205 {
            if r(9314) < 0.78 {
                Form::Paper
            } else {
                Form::Cup
            }
        } else if (0.001..0.0018).contains(&choice) && pixel[0] >= 183 {
            if r(9315) < 0.52 {
                Form::Cock
            } else {
                Form::Hen
            }
        } else if choice < 0.04 + 0.41 * colony * colony {
            let species = hash(u / 4, v / 4, 9316);
            if species < 0.26 && colony > 0.45 {
                Form::Daisy
            } else if species < 0.53 && colony > 0.34 {
                Form::Clover
            } else if species > 0.75 && pixel[0] < 217 {
                Form::Plantain
            } else {
                Form::BentGrass
            }
        } else {
            continue;
        };
        let count = if matches!(form, Form::Daisy | Form::Clover) {
            1 + (3.0 * r(9317)) as usize
        } else {
            1
        };
        let cx = margins.origin[0] + (u as f64 + 0.21 + 0.58 * r(9318)) * margins.cell;
        let cz = margins.origin[1] + (v as f64 + 0.21 + 0.58 * r(9319)) * margins.cell;
        for n in 0..count {
            let noise = |salt| r(salt + 43 * n as u32);
            let angle = noise(9320) * std::f64::consts::TAU;
            let spread = if n == 0 {
                0.0
            } else {
                0.11 + 0.33 * noise(9321)
            };
            let (x, z) = (cx + spread * angle.cos(), cz + spread * angle.sin());
            let Some(s) = cover.sample(x, z) else {
                continue;
            };
            let green = s.green.unwrap_or(0.);
            let bird = matches!(form, Form::Cock | Form::Hen);
            if s.canopy > (if bird { 0.35 } else { 0.65 })
                || (!mown && green < if form.is_plant() || bird { 0.20 } else { 0.08 })
                || !dry(x, z)
            {
                continue;
            }
            let radius = 0.14;
            let grad = [
                (ground(x + radius, z) - ground(x - radius, z)) / (2. * radius),
                (ground(x, z + radius) - ground(x, z - radius)) / (2. * radius),
            ];
            if grad[0].hypot(grad[1]) > if bird { 0.22 } else { 0.55 } {
                continue;
            }
            let size = if bird {
                0.96 + 0.08 * noise(9323)
            } else {
                0.80 + 0.38 * noise(9323)
            } as f32;
            let tone = (0.84 + 0.23 * noise(9324)) as f32;
            let height = if mown && form.is_plant() {
                size * 0.66
            } else {
                size
            };
            emit(Plant {
                kind: Kind::Verge(form),
                pos: [x, ground(x, z), z],
                yaw: std::f64::consts::TAU * noise(9325),
                scale: [size, height, size],
                rank: noise(9326) as f32,
                tint: [tone, tone, tone],
                grad: grad.map(|g| g as f32),
                tip: TIP_NONE,
            });
            counts[form as usize] += 1;
        }
    }
    counts
}
