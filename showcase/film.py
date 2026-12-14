"""Render from showcase/ with render.sh."""

from manim import *
import manimpango
from pathlib import Path

for font in ["Geist", "JetBrains Mono"]:
    manimpango.register_font(str(Path(font + ".ttf").resolve()))
CANVAS = "#FAF9FF"
LAVENDER = "#ECE8FF"
PAPER = "#FFFFFF"
CHARCOAL = "#252238"
SLATE = "#56536B"
VIOLET = "#5B45A8"
PERIWINKLE = "#9482F5"
BORDER = "#C5BCED"
TEAL = "#006B62"
AMBER = "#924700"
ROSE = "#B42F41"
TINTS = {TEAL: "#D2F6E8", AMBER: "#FFE7CE", ROSE: "#FFE4E7", VIOLET: LAVENDER}
LOGO_PURPLE = "#4B3BF0"
LOGO_LIME = "#C8F169"
phone = "+94 77 123 4567"


def pt(x, y):
    return np.array([x, y, 0.0])


def t(s, x=0, y=0, size=32, c=CHARCOAL, mono=False, w=12.8):
    m = Text(
        s,
        font="JetBrains Mono" if mono else "Geist",
        font_size=size,
        color=c,
        disable_ligatures=True,
    )
    if m.width > w:
        m.scale_to_fit_width(w)
    return m.move_to(pt(x, y))


def box(x, y, w, h, fill=PAPER, edge=BORDER, r=0.22):
    return RoundedRectangle(
        width=w,
        height=h,
        corner_radius=r,
        fill_color=fill,
        fill_opacity=1,
        stroke_color=edge,
        stroke_width=1.5,
    ).move_to(pt(x, y))


class Panel(VGroup):
    """Keep the soft shadow and white surface together during morphs."""

    def __init__(self, x, y, w, h, r=0.22):
        layers = [
            box(x, y - delta, w + delta, h + delta, VIOLET, VIOLET, r + delta / 2)
            .set_stroke(width=0)
            .set_fill(opacity=0.035)
            for delta in (0.04, 0.08, 0.12)
        ]
        super().__init__(*layers, box(x, y, w, h, PAPER, BORDER, r))


def chip(s, x, y, w, c=TEAL):
    fill = TINTS[c]
    return VGroup(box(x, y, w, 0.68, fill, c, 0.33), t(s, x, y, 23, c, w=w - 0.28))


def mark():
    return VGroup(
        box(0, 0, 1.6, 1.6, LOGO_PURPLE, LOGO_PURPLE, 0.48),
        VMobject(stroke_width=11, stroke_color=PAPER).set_points_as_corners(
            [pt(-0.34, 0.19), pt(0, -0.32), pt(0.34, 0.19)]
        ),
        Dot(pt(0, 0.39), 0.105, color=LOGO_LIME),
    )


def sign_in_button():
    return VGroup(
        Panel(0, 0, 5.5, 1.1, 0.52),
        mark().scale(0.46).shift(1.98 * LEFT),
        t("Sign in with Vouch", 0.51, 0, 32, CHARCOAL),
    )


def logo():
    return VGroup(mark(), t("vouch", size=104)).arrange(RIGHT, buff=0.38)


def light(c=TEAL):
    return VGroup(
        *[
            Dot(radius=r, color=c, fill_opacity=a)
            for r, a in [(0.26, 0.08), (0.16, 0.18), (0.09, 1), (0.036, 1)]
        ]
    )


def link(a, b, c=VIOLET):
    return Line(a, b, color=c, stroke_width=2)


def packet(path, c=TEAL, *, draw=True):
    # Create shortens the live path while drawing. Travel on the full geometry.
    dot = light(c).move_to(path.get_start())
    travel = MoveAlongPath(dot, path.copy())
    if draw:
        travel = AnimationGroup(Create(path), travel)
    return Succession(travel, FadeOut(dot, run_time=0.2))


def card(x, y, name, value, c, w=3.75):
    return VGroup(
        Panel(x, y, w, 1.65),
        t(name, x, y + 0.32, 22, c, True, w - 0.25),
        t(value, x, y - 0.29, 28, CHARCOAL, w=w - 0.32),
    )


def constellation(n=96):
    rng = np.random.default_rng(83)
    starts = rng.uniform([-6.9, -3.8, 0], [6.9, 3.8, 0], (n, 3))
    bends = np.cross(OUT, starts) * rng.uniform(-0.38, 0.48, (n, 1))
    launch = rng.uniform(0, 0.28, (n, 1))
    arrival = rng.uniform(0.66, 1, (n, 1))
    acceleration = rng.uniform(1.25, 2.5, (n, 1))
    particles = VGroup()
    for start in starts:
        color = rng.choice([TEAL, PERIWINKLE, VIOLET, BORDER]).item()
        radius = rng.uniform(0.02, 0.06)
        trail = VMobject(stroke_color=color, stroke_width=radius * 48, stroke_opacity=0.38)
        particles.add(VGroup(trail, Dot(start, radius, color=color)))

    def positions(alpha):
        u = np.clip((alpha - launch) / (arrival - launch), 0, 1) ** acceleration
        return (1 - u) * (starts + 4 * u * bends)

    def converge(group, alpha):
        heads, tails = positions(alpha), positions(alpha - 0.022)
        for (trail, dot), head, tail in zip(group, heads, tails):
            trail.set_points_as_corners([tail, head])
            dot.move_to(head)

    return particles, converge


def ink(obj):
    """Trace each letter from left to right, preserving colored panel backgrounds."""
    if isinstance(obj, Text):
        return Write(
            obj,
            stroke_width=1.35,
            lag_ratio=min(0.22, 2.7 / max(1, len(obj))),
            run_time=1,
        )
    if isinstance(obj, Panel):
        return FadeIn(obj, run_time=0.35)
    if isinstance(obj, VGroup):
        return AnimationGroup(*(ink(child) for child in obj), lag_ratio=0.12)
    return FadeIn(obj, run_time=0.35)


class Film(Scene):
    def setup(self):
        y, x = np.mgrid[-1:1:540j, -1:1:960j]
        # Overlap soft pools of the existing pastels around a bright center.
        img = np.broadcast_to(ManimColor(CANVAS).to_rgb(), (*x.shape, 3)).copy()
        for color, cx, cy, width, height, strength in [
            (LAVENDER, 0.0, 0.0, 1.6, 1.6, 0.5),
            (PERIWINKLE, -0.93, -0.85, 0.9, 1.12, 0.32),
            (TINTS[TEAL], 0.93, -0.95, 0.87, 0.95, 0.75),
            (TINTS[ROSE], -0.88, 0.96, 0.80, 0.92, 0.82),
            (PERIWINKLE, 0.91, 0.92, 0.92, 1.10, 0.30),
            (PAPER, 0.0, 0.0, 0.65, 0.85, 0.70),
        ]:
            distance = ((x - cx) / width) ** 2 + ((y - cy) / height) ** 2
            weight = strength * np.exp(-distance)
            img += weight[..., None] * (ManimColor(color).to_rgb() - img)
        img = np.rint(img * 255)
        img[10::24, 10::24] -= [27, 29, 12]
        self.bg = ImageMobject(img.astype("uint8")).scale_to_fit_width(
            config.frame_width + 0.01
        )
        self.add(self.bg)

    # Every hold time is stretched, so text stays on screen longer. Animations keep their speed.
    SLOW = 1.4

    def beat(self, time):
        time *= self.SLOW
        if time - self.time > 0.03:
            self.wait(time - self.time)

    def wipe(self):
        self.play(
            *[FadeOut(m, shift=0.18 * UP) for m in self.mobjects if m is not self.bg],
            run_time=0.4,
        )

    def heading(self, k, title):
        h = VGroup(t(k, 0, 3.29, 20, VIOLET, True), t(title, 0, 2.47, 43))
        self.play(ink(h), run_time=1.65)

    def end(self, n):
        self.beat(n - 0.5)
        self.wipe()
        self.beat(n)


class Exposure(Film):
    def construct(self):
        self.heading("01   /   THE ASK", "Why does every app need your number?")
        core = chip(phone, 0, -0.3, 3.5, AMBER)
        self.play(ink(core), run_time=0.8)
        for i, (x, y, name) in enumerate(
            [
                (-4.5, 1, "BOOK CLUB"),
                (4.5, 1, "FORUM"),
                (-4.5, -1.7, "MARKET"),
                (4.5, -1.7, "REVIEWS"),
            ]
        ):
            path = link(pt(np.sign(x) * 1.76, -0.3), pt(x - np.sign(x) * 1.8, y), AMBER)
            self.play(
                packet(path, AMBER),
                ink(card(x, y, name, phone, AMBER, 3.55)),
                run_time=0.9,
            )
        self.play(
            FadeIn(box(4.5, -1.7, 3.6, 1.7, TINTS[ROSE], ROSE)),
            Flash(pt(4.5, -1.7), color=ROSE, flash_radius=1.05),
            run_time=0.4,
        )
        self.play(
            ink(
                VGroup(
                    t("DATA LEAK", 4.5, -1.38, 22, ROSE, True), t(phone, 4.5, -1.98, 29)
                )
            ),
            ink(
                t(
                    "Every stored copy is one more place it can leak.",
                    0,
                    -3.15,
                    27,
                    ROSE,
                )
            ),
            run_time=1,
        )
        self.beat(8.87)
        self.wipe()
        self.play(ink(t("What if all they need is", 0, 0.6, 46)), run_time=1.65)
        self.beat(11.3)
        answer = t("a yes?", 0, -0.62, 78, TEAL)
        self.play(ink(answer), run_time=1.05)
        self.play(Create(Underline(answer[:-1], buff=0.13, color=TEAL)), run_time=0.55)
        self.end(14.56)


class Brand(Film):
    def construct(self):
        dots, converge = constellation()
        self.play(FadeIn(dots), run_time=0.4)
        m = logo()
        symbol, word = m
        target = symbol.get_center()
        symbol.move_to(ORIGIN)
        # Grow the mark over the last arriving particles, then open space for the name.
        self.play(
            UpdateFromAlphaFunc(dots, converge, rate_func=linear, run_time=1.25),
            GrowFromCenter(
                symbol,
                rate_func=squish_rate_func(smooth, 0.63, 1),
                run_time=1.47,
            ),
        )
        self.remove(dots)
        self.play(
            LaggedStart(
                symbol.animate(run_time=0.45).move_to(target),
                Write(word, stroke_width=1.35, lag_ratio=0.2, run_time=0.57),
                lag_ratio=0.8,
            )
        )
        self.play(
            m.animate.shift(0.52 * UP),
            ink(t("Verify, don't collect.", 0, -1.03, 40, VIOLET)),
            run_time=1.9,
        )
        self.beat(5.98)
        self.wipe()
        self.play(ink(sign_in_button()), run_time=0.9)
        self.beat(7.96)
        self.wipe()
        self.beat(8.46)


class SignIn(Film):
    def construct(self):
        self.heading("02   /   APP SIGN-IN", "One check to unlock event RSVPs")
        ui = Panel(0, -0.52, 8.7, 4.46, 0.38)

        def page(label, title, desc, action):
            return VGroup(
                t(label, 0, 0.99, 22, VIOLET, True),
                t(title, 0, 0.14, 37, CHARCOAL, w=8),
                t(desc, 0, -0.71, 25, SLATE, w=8),
                chip(action, 0, -1.84, 5, VIOLET),
            )

        pages = [
            page(
                "BOOK CLUB",
                "Saturday reading circle",
                "Verify phone control to reserve your seat.",
                "Sign in with Vouch",
            ),
            page(
                "VOUCH   /   PASSKEY",
                "Unlock with your passkey",
                "Use your fingerprint, face or device PIN.",
                "Confirm",
            ),
            page(
                "VOUCH   /   CONSENT",
                "Share verification with this app?",
                "App-specific ID and verification only. No phone number.",
                "Allow",
            ),
            page(
                "WALLET   /   PHONE",
                phone,
                "The issuer uses your number to send a code.",
                "Send code",
            ),
            page(
                "VERIFICATION CODE",
                "4   8   1   0   3   6",
                "A correct code proves control of this phone.",
                "Verify code",
            ),
        ]
        self.play(FadeIn(ui), ink(pages[0]), run_time=1.35)
        for i, start in enumerate([4, 6.47, 9.14, 11.81]):
            self.beat(start)
            self.play(
                Flash(pt(1.9, -1.84), color=VIOLET, flash_radius=0.23),
                FadeOut(pages[i], shift=LEFT * 0.4),
                run_time=0.2,
            )
            self.play(ink(pages[i + 1]), run_time=1.25)
        self.beat(14.28)
        button = sign_in_button().scale(1.35).shift(0.15 * UP)
        self.play(FadeOut(pages[-1]), Transform(ui, button[0]), run_time=0.5)
        self.play(
            ink(button[1:]),
            ink(t("Behind one button", 0, -1.43, 39, VIOLET)),
            run_time=1.05,
        )
        self.end(17.56)


class Prove(Film):
    def construct(self):
        self.heading(
            "03   /   UNDER THE HOOD", "One fresh secret. Two different fingerprints."
        )
        nodes = [
            card(0, 0.43, "WALLET", "One-time secret", VIOLET),
            card(-4.47, 0.43, "ISSUER", "Phone + code", AMBER),
            card(4.47, 0.43, "VOUCH SSO", "Account + app", VIOLET),
        ]
        self.play(LaggedStart(*[ink(n) for n in nodes], lag_ratio=0.28), run_time=1.25)
        for sign, c, label, val in [
            (-1, AMBER, "Holder commitment", "H · 91ac"),
            (1, VIOLET, "Expected receipt", "R · 37be"),
        ]:
            arc = ArcBetweenPoints(
                pt(0, -0.42), pt(sign * 4.47, -0.42), angle=sign * 1.52, color=c
            )
            self.play(
                packet(arc, c),
                ink(
                    VGroup(
                        t(label, sign * 3, -1.96, 26, c),
                        t(val, sign * 3, -2.56, 23, CHARCOAL, True),
                    )
                ),
                run_time=1.35,
            )
        self.beat(6.56)
        path = link(pt(-2.58, 0.43), pt(-1.88, 0.43), AMBER)
        self.play(
            packet(path, AMBER, draw=False),
            ink(
                t(
                    "The issuer signs a credential with no phone number.",
                    0,
                    -3.33,
                    25,
                    TEAL,
                )
            ),
            run_time=1.25,
        )
        self.beat(9.31)
        self.wipe()
        self.heading("04   /   ZERO-KNOWLEDGE PROOF", "Midnight verifies the proof")
        center = pt(-3.35, -0.36)
        rings = VGroup(
            *[
                RegularPolygon(
                    n=6,
                    radius=1.9 - i * 0.115,
                    color=PERIWINKLE if i % 2 else VIOLET,
                    stroke_width=2.5,
                )
                .rotate(i * 0.14)
                .move_to(center)
                for i in range(10)
            ]
        )
        self.play(
            Create(rings),
            ink(t("ZK", -3.35, -0.36, 53, TEAL)),
            ink(t("Credential + secret", -3.35, -2.85, 26)),
            run_time=1.25,
        )
        checks = [
            "Trusted issuer signature",
            "Correct channel",
            "Bound to this wallet",
            "Still valid",
            "Credential unused",
        ]
        for i, name in enumerate(checks):
            y = 1.12 - 0.76 * i
            self.play(
                Rotate(rings, angle=0.55, rate_func=linear),
                ink(
                    VGroup(
                        Dot(pt(0.25, y), 0.09, color=TEAL),
                        t(name, size=28).next_to(pt(0.55, y), RIGHT, buff=0),
                    ),
                ),
                run_time=1.3,
            )
        self.beat(20.15)
        self.wipe()
        self.heading("MIDNIGHT   /   PREPROD", "A public receipt. A single use.")
        row = VGroup(
            card(-3.1, 0.22, "RECEIPT   /   SMS", "R · 37be", TEAL, 5.55),
            card(3.1, 0.22, "USED MARK   /   NULLIFIER", "N · b847", VIOLET, 5.55),
        )
        self.play(ink(row), run_time=1)
        self.play(
            ink(t("No phone number or account ID on the ledger", 0, -1.26, 28)),
            run_time=1.05,
        )
        self.beat(25.01)
        self.play(ink(chip("Replay rejected", 0, -2.48, 4, ROSE)), run_time=0.8)
        self.end(27.79)


class Result(Film):
    def construct(self):
        self.heading("05   /   OPENID CONNECT", "What apps receive")
        self.play(
            ink(t("Matching receipt finalized", 0, 1.49, 25, TEAL, True)), run_time=0.85
        )
        self.play(FadeIn(Panel(0, -0.15, 9.5, 2.15)), run_time=0.35)
        self.play(
            ink(t('sub = "app_7f2a…"', 0, 0.25, 29, CHARCOAL, True)),
            ink(t("verified_phone_control = true", 0, -0.55, 29, TEAL, True)),
            run_time=1,
        )
        self.play(ink(chip("Event RSVPs unlocked", 0, -2.25, 5)), run_time=0.8)
        self.beat(6.19)
        self.wipe()
        self.heading(
            "ONE PASSKEY   /   APP-SPECIFIC IDs",
            "Same person. Different IDs in each app.",
        )
        self.play(
            LaggedStart(
                *[
                    ink(card(x, 0, name, ident, c))
                    for x, name, ident, c in [
                        (-4.3, "BOOK CLUB", "app_7f2a…", TEAL),
                        (0, "FORUM", "app_31ed…", VIOLET),
                        (4.3, "MARKET", "app_c890…", AMBER),
                    ]
                ],
                lag_ratio=0.25,
            ),
            run_time=1.5,
        )
        self.play(
            ink(
                t(
                    "Verify phone control  /  Email control  /  Domain eligibility",
                    0,
                    -2.06,
                    28,
                    CHARCOAL,
                )
            ),
            run_time=1.35,
        )
        self.end(12.83)


class Finale(Film):
    def construct(self):
        # A field of verification pulses flowing between concentric rings.
        rng = np.random.default_rng(12)
        y, x = np.mgrid[-4:4:540j, -7.11:7.11:960j]
        radius = np.hypot(x, y)
        angle = np.arctan2(y, x)
        signals = (
            (np.cos(135 * angle + radius * 1.5) > 0.92)
            & (np.cos(17 * radius + angle * 18) > 0.62)
            & (radius > 1.15)
        )
        pix = np.zeros((540, 960, 4), dtype="uint8")
        pix[:, :, :3] = ManimColor(PERIWINKLE).to_int_rgb()
        pix[:, :, 3] = signals * 135
        field = ImageMobject(pix).scale_to_fit_height(8)
        spokes = VGroup()
        for i in range(36):
            a = i * TAU / 36
            p = pt(np.cos(a), np.sin(a))
            spokes.add(
                VGroup(
                    link(p * 1.2, p * 5.5, BORDER),
                    light(TEAL if i % 3 else VIOLET)
                    .scale(0.66)
                    .move_to(p * rng.uniform(1.45, 5.4)),
                )
            )
        self.add(field)
        symbol = mark()
        self.play(GrowFromCenter(symbol), GrowFromCenter(spokes), run_time=0.85)
        self.play(Rotate(spokes, angle=0.32), run_time=1.15)
        wordmark = logo().shift(0.48 * UP)
        self.play(
            FadeOut(spokes, scale=0.1),
            FadeOut(field),
            Transform(symbol, wordmark[0]),
            run_time=0.75,
        )
        self.play(ink(wordmark[1]), run_time=0.95)
        self.play(ink(t("Verify, don't collect.", 0, -1.04, 39, VIOLET)), run_time=2)
        self.beat(7.42)


class Separation(Film):
    """From one request's split records to a field of verification signals."""

    mint = "#66F7C7"
    gold = "#FFBE8B"
    night = "#0C1025"

    def records(self):
        self.heading("SEPARATION OF KNOWLEDGE", "Who sees what?")
        rows = [
            (-3.24, 1.02, "ISSUER", "Phone number + holder commitment", AMBER),
            (3.24, 1.02, "SIGN-IN SERVICE", "Account + app + receipt", VIOLET),
            (-3.24, -0.78, "WALLET RELAY", "One-time proof inputs + receipt", VIOLET),
            (3.24, -0.78, "MIDNIGHT", "Public receipt + used mark", VIOLET),
            (0, -2.58, "APP", "App-specific ID + verification", TEAL),
        ]
        records = [
            VGroup(
                Panel(x, y, 6.13, 1.51),
                t(name, x, y + 0.31, 21, color, True),
                t(data, x, y - 0.26, 26, w=5.6),
            )
            for x, y, name, data, color in rows
        ]
        self.play(
            LaggedStart(*(ink(row) for row in records), lag_ratio=0.44), run_time=3.65
        )
        self.beat(7.18)

    def missing_link(self):
        dark = Rectangle(
            width=14.3,
            height=8.1,
            stroke_width=0,
            fill_color=self.night,
            fill_opacity=1,
        )
        self.play(FadeIn(dark), run_time=0.6)
        # Keep the backdrop, discard the covered records before moving the camera back.
        self.clear()
        self.add(self.bg, dark)
        endpoints = VGroup()
        paths = VGroup()
        sparks = []
        for side, name, value, color in [
            (-1, "PHONE NUMBER", phone, self.gold),
            (1, "APP ACCOUNT", "app_7f2a…", BORDER),
        ]:
            x = side * 4.63
            endpoints.add(
                VGroup(t(name, x, 1.48, 23, color, True), t(value, x, 0.68, 32, PAPER))
            )
            path = link(pt(side * 2.65, 0.68), pt(side * 0.58, 0.68), color).set_stroke(
                width=4
            )
            paths.add(path)
            for i in range(16):
                theta = TAU * i / 16
                delta = pt(0.36 * np.cos(theta), 0.84 * np.sin(theta)) * (
                    0.6 + 0.2 * (i % 3)
                )
                spark = Dot(path.get_end(), radius=0.02 + 0.009 * (i % 3), color=color)
                sparks.append(FadeOut(spark, shift=delta, scale=0.15))
        self.play(ink(endpoints), run_time=1.05)
        self.play(
            *(packet(p, p.get_color()) for p in paths),
            run_time=1.2,
        )
        self.play(*sparks, FadeOut(paths), run_time=0.6)
        self.play(
            ink(
                VGroup(
                    t("No single backend service sees both", 0, -0.88, 44, PAPER),
                    t(
                        "your phone number and your app account.",
                        0,
                        -1.93,
                        39,
                        self.mint,
                    ),
                )
            ),
            run_time=1.65,
        )
        self.beat(13.5)
        self.play(
            *[
                FadeOut(m, scale=0.6)
                for m in self.mobjects
                if m is not self.bg and m is not dark
            ],
            run_time=0.45,
        )

    def signal_field(self):
        # Each moving segment is a separate cubic path. Batch them into three
        # strokes for a soft halo without hundreds of per-frame Manim updaters.
        rng = np.random.default_rng(18)
        count = 240
        phase = rng.random(count)
        speed = rng.uniform(0.35, 0.61, count)
        start = rng.uniform(-4.8, 4.8, count)
        end = np.array([1.52, 0, -1.52])[np.arange(count) % 3]
        clock = ValueTracker(0)

        def position(u):
            spread = 1 + 1.9 * np.exp(-1.65 * clock.get_value())
            y = (
                start * (1 - u) ** 2 + end * u**2 + 0.35 * np.sin(2 * PI * u) * (1 - u)
            ) * spread
            return np.column_stack((-7.3 + 10 * u, y, np.zeros(count)))

        def stream(group):
            u = (phase + speed * clock.get_value()) % 1
            head = position(u)
            for layer, length in zip(group, [0.052, 0.034, 0.009]):
                tail = position(np.maximum(0, u - length))
                layer.set_points(
                    np.stack([tail, tail, head, head], axis=1).reshape(-1, 3)
                )

        trails = VGroup(
            *[
                VMobject(stroke_color=c, stroke_width=w, stroke_opacity=a)
                for c, w, a in [
                    (self.mint, 7, 0.11),
                    (self.mint, 3.2, 0.88),
                    (PAPER, 2, 1),
                ]
            ]
        )
        stream(trails)
        targets = VGroup(
            *[
                VGroup(
                    box(4.59, y, 3.78, 1.18, "#171F38", "#43647A"),
                    t(label, 4.59, y + 0.22, 18, BORDER, True),
                    t(ident, 4.59, y - 0.21, 22, self.mint, True),
                    light(self.mint).move_to(pt(2.7, y)),
                )
                for label, ident, y in [
                    ("BOOK CLUB", "app_7f2a…", 1.52),
                    ("FORUM", "app_31ed…", 0),
                    ("MARKET", "app_c890…", -1.52),
                ]
            ]
        )
        # Mask the outer edges of the field under the captions.
        bands = VGroup(
            *[
                Rectangle(
                    width=14.3,
                    height=1.56,
                    fill_color=self.night,
                    fill_opacity=1,
                    stroke_width=0,
                ).move_to(pt(0, y))
                for y in [3.22, -3.22]
            ]
        )
        self.play(FadeIn(trails), FadeIn(bands), run_time=0.3)
        trails.add_updater(stream)
        captions = Succession(
            ink(t("Identity stays separated.", 0, 3.12, 39, PAPER)),
            ink(t("Verification succeeds.", 0, -3.12, 39, self.mint)),
            Wait(0.6),
            run_time=3.71,
        )
        self.play(
            clock.animate(rate_func=linear, run_time=3.71).set_value(3.71),
            FadeIn(targets, shift=0.45 * RIGHT, run_time=0.95),
            captions,
        )
        trails.clear_updaters()
        self.play(
            *[
                FadeOut(m)
                for m in self.mobjects
                if m is not self.bg and not isinstance(m, Rectangle) and m is not clock
            ],
            run_time=0.35,
        )
        self.play(ink(t("Privacy by design.", 0, 0, 58, self.mint)), run_time=1.15)
        self.end(21.2)

    def construct(self):
        self.records()
        self.missing_link()
        self.signal_field()
