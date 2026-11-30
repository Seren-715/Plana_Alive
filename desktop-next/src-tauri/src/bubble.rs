use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
impl Rect {
    pub fn valid(self) -> bool {
        [self.x, self.y, self.width, self.height]
            .iter()
            .all(|v| v.is_finite())
            && self.width > 0.
            && self.height > 0.
    }
}
#[derive(Serialize)]
pub struct Placement {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub side: &'static str,
}
// All coordinates are physical desktop pixels, including negative monitor origins.
pub fn place(
    model: Rect,
    head: Rect,
    work: Rect,
    width: f64,
    height: f64,
    scale: f64,
) -> Placement {
    let gap = 12. * scale;
    let margin = 8. * scale;
    let width = width.min((work.width - 2. * margin).max(1.));
    let height = height.min((work.height - 2. * margin).max(1.));
    let left = model.x - work.x - margin;
    let right = work.x + work.width - margin - model.x - model.width;
    let (x, y, side) =
        if right >= width + gap && right >= left || left < width + gap && right >= width + gap {
            (
                model.x + model.width + gap,
                head.y + head.height * 0.5 - height * 0.5,
                "right",
            )
        } else if left >= width + gap {
            (
                model.x - width - gap,
                head.y + head.height * 0.5 - height * 0.5,
                "left",
            )
        } else if model.y - work.y >= height + gap + margin {
            (
                head.x + head.width * 0.5 - width * 0.5,
                model.y - height - gap,
                "above",
            )
        } else {
            (
                head.x + head.width * 0.5 - width * 0.5,
                model.y + model.height + gap,
                "below",
            )
        };
    Placement {
        x: x.clamp(work.x + margin, work.x + work.width - margin - width),
        y: y.clamp(work.y + margin, work.y + work.height - margin - height),
        width,
        height,
        side,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn rect(x: f64, y: f64, w: f64, h: f64) -> Rect {
        Rect {
            x,
            y,
            width: w,
            height: h,
        }
    }
    #[test]
    fn sides_avoid_the_whole_model() {
        let work = rect(0., 0., 1920., 1080.);
        for x in [10., 850., 1600.] {
            for height in [300., 700.] {
                let m = rect(x, 100., 300., height);
                let b = place(m, rect(x + 60., 110., 160., 100.), work, 250., 100., 1.);
                assert!(b.x + b.width <= m.x || b.x >= m.x + m.width);
                assert!(b.x >= 8. && b.x + b.width <= 1912.);
            }
        }
    }
    #[test]
    fn negative_monitor_and_scaled_coordinates() {
        let b = place(
            rect(-500., 200., 400., 800.),
            rect(-450., 220., 220., 160.),
            rect(-2560., 0., 2560., 1440.),
            480.,
            180.,
            1.5,
        );
        assert_eq!(b.side, "left");
        assert!(b.x + b.width <= -500. && b.x >= -2548.);
        assert!(b.y >= 12. && b.y + b.height <= 1428.);
    }
    #[test]
    fn narrow_work_area_uses_vertical_space() {
        let b = place(
            rect(50., 300., 400., 450.),
            rect(140., 310., 180., 100.),
            rect(0., 0., 500., 1000.),
            220.,
            100.,
            1.,
        );
        assert_eq!(b.side, "above");
        assert!(b.y + b.height < 300.);
    }
}
