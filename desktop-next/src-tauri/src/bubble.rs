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
    head: Rect,
    work: Rect,
    width: f64,
    height: f64,
    scale: f64,
    spacing_percent: f64,
    vertical_offset: f64,
) -> Placement {
    // Positive spacing always moves away from the head, on either side.
    // Do not anchor to the full model: weapons and hair can extend far past the face.
    let gap = (12. * scale + head.width * spacing_percent / 100.).max(0.);
    let margin = (8. * scale).min(work.width / 4.).min(work.height / 4.);
    let width = width.min((work.width - 2. * margin).max(1.));
    let height = height.min((work.height - 2. * margin).max(1.));
    let left = head.x - work.x - margin;
    let right = work.x + work.width - margin - head.x - head.width;
    let (x, y, side) =
        if right >= width + gap && right >= left || left < width + gap && right >= width + gap {
            (
                head.x + head.width + gap,
                head.y + head.height * 0.5 - height * 0.5,
                "right",
            )
        } else if left >= width + gap {
            (
                head.x - width - gap,
                head.y + head.height * 0.5 - height * 0.5,
                "left",
            )
        } else if head.y - work.y >= height + gap + margin {
            (
                head.x + head.width * 0.5 - width * 0.5,
                head.y - height - gap,
                "above",
            )
        } else {
            (
                head.x + head.width * 0.5 - width * 0.5,
                head.y + head.height + gap,
                "below",
            )
        };
    Placement {
        x: x.clamp(work.x + margin, work.x + work.width - margin - width),
        y: (y + vertical_offset).clamp(work.y + margin, work.y + work.height - margin - height),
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
    fn sides_stay_next_to_the_head() {
        let work = rect(0., 0., 1920., 1080.);
        for x in [10., 850., 1600.] {
            for width in [180., 320.] {
                let head = rect(x + 60., 110., 160., 100.);
                let b = place(head, work, width, 100., 1., 0., 0.);
                let distance = if b.side == "left" {
                    head.x - b.x - b.width
                } else {
                    b.x - head.x - head.width
                };
                assert_eq!(distance, 12.);
                assert_eq!(b.y + b.height / 2., head.y + head.height / 2.);
                assert!(b.x >= 8. && b.x + b.width <= 1912.);
            }
        }
    }
    #[test]
    fn negative_monitor_and_scaled_coordinates() {
        let b = place(
            rect(-450., 220., 220., 160.),
            rect(-2560., 0., 2560., 1440.),
            480.,
            180.,
            1.5,
            0.,
            0.,
        );
        assert_eq!(b.side, "left");
        assert_eq!(b.x + b.width, -468.);
        assert!(b.x >= -2548.);
        assert!(b.y >= 12. && b.y + b.height <= 1428.);
    }
    #[test]
    fn narrow_work_area_uses_vertical_space() {
        let b = place(
            rect(140., 310., 180., 100.),
            rect(0., 0., 500., 1000.),
            220.,
            100.,
            1.,
            0.,
            0.,
        );
        assert_eq!(b.side, "above");
        assert_eq!(b.y + b.height, 298.);
    }

    #[test]
    fn custom_spacing_has_the_same_distance_after_switching_sides() {
        let work = rect(0., 0., 1920., 1080.);
        for spacing in [-40., -5., 0., 20., 40.] {
            for (x, side) in [(100., "right"), (1600., "left")] {
                let head = rect(x, 110., 160., 100.);
                let b = place(head, work, 250., 100., 1., spacing, 0.);
                assert_eq!(b.side, side);
                let distance = if side == "left" {
                    head.x - b.x - b.width
                } else {
                    b.x - head.x - head.width
                };
                assert_eq!(distance, (12. + 160. * spacing / 100.).max(0.));
            }
        }
    }

    #[test]
    fn spacing_is_considered_before_choosing_a_side() {
        let b = place(
            rect(400., 100., 160., 100.),
            rect(0., 0., 850., 600.),
            250.,
            100.,
            1.,
            40.,
            0.,
        );
        assert_eq!(b.side, "left");
        assert_eq!(400. - b.x - b.width, 76.);
    }

    #[test]
    fn below_fallback_stays_next_to_head_and_avoids_taskbar() {
        let b = place(
            rect(140., 10., 180., 100.),
            rect(0., 0., 500., 760.),
            220.,
            100.,
            1.,
            0.,
            0.,
        );
        assert_eq!(b.side, "below");
        assert_eq!(b.y, 122.);
        assert!(b.y + b.height <= 752.);
    }

    #[test]
    fn dpi_scales_the_entire_placement_consistently() {
        for scale in [1., 1.25, 1.5, 2.] {
            let b = place(
                rect(100. * scale, 200. * scale, 160. * scale, 100. * scale),
                rect(0., 0., 1920. * scale, 1080. * scale),
                250. * scale,
                100. * scale,
                scale,
                20.,
                30. * scale,
            );
            assert_eq!(b.x / scale, 304.);
            assert_eq!(b.y / scale, 230.);
        }
    }

    #[test]
    fn dragging_across_screen_keeps_the_bubble_inside_work_area() {
        let work = rect(-1920., -300., 1920., 1040.);
        for step in 0..=192 {
            let head = rect(
                -2020. + step as f64 * 10.,
                -350. + step as f64 * 5.,
                160.,
                100.,
            );
            for spacing in [-40., 0., 40.] {
                let b = place(head, work, 250., 150., 1., spacing, 40.);
                assert!(b.x >= -1912. && b.x + b.width <= -8.);
                assert!(b.y >= -292. && b.y + b.height <= 732.);
            }
        }
    }

    #[test]
    fn very_small_work_area_does_not_invert_clamp_limits() {
        let b = place(
            rect(0., 0., 160., 100.),
            rect(0., 0., 10., 10.),
            250.,
            150.,
            2.,
            0.,
            0.,
        );
        assert_eq!(b.width, 5.);
        assert_eq!(b.height, 5.);
        assert_eq!(b.x, 2.5);
        assert_eq!(b.y, 2.5);
    }
}
