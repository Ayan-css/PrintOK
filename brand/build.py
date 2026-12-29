"""
Builds the PrintOk brand kit from one definition of the mark.

    python3 brand/build.py        (needs rsvg-convert and ImageMagick for PNG/ICO)

Everything under brand/ except this file and README.md is generated; edit the
constants here, not the outputs. The wordmark is outlined from Space Grotesk
Bold into brand/wordmark.json, so no SVG here needs the font to render.
"""
import json
import os
import shutil
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(HERE, '..', 'apps', 'customer-web', 'public')

# ------------------------------------------------------------------ colours --
COLOURS = {
    'black':         ('#000000', 'The mark, headings, the night sky the product opens on.'),
    'white':         ('#ffffff', 'Pages and cards; the mark on black.'),
    'magenta':       ('#e5006f', 'The one accent, a printing ink. The dot, the main button, what needs attention now.'),
    'magenta-shade': ('#8f0045', "The main button's edge."),
    'magenta-text':  ('#c4005f', 'The accent when it is words on white.'),
    'grey':          ('#636363', 'Secondary text on white.'),
    'line':          ('#d6d6d6', 'Rules and card edges.'),
    'wash':          ('#f4f4f4', 'The page behind cards.'),
}
C = {k: v[0] for k, v in COLOURS.items()}

FONTS = [
    ('Space Grotesk', 'Display: headings, numbers, the wordmark', '700 / 500',
     'https://fonts.google.com/specimen/Space+Grotesk', 'SIL OFL 1.1'),
    ('Inter', 'Body: interface text, forms, tables', '400 / 500 / 600',
     'https://fonts.google.com/specimen/Inter', 'SIL OFL 1.1'),
    ('Noto Sans Devanagari', 'Hindi: posters, customer-facing Hindi', '400 / 700',
     'https://fonts.google.com/noto/specimen/Noto+Sans+Devanagari', 'SIL OFL 1.1'),
]

# --------------------------------------------------------------------- mark --
# 64×64. The corner square of a QR code, with a stem: scan the square, and it
# is already the P of PrintOk. The dot in the middle is the ink.
P = ('M16 3h32a7 7 0 0 1 7 7v32a7 7 0 0 1-7 7H19v9a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3V10a7 7 0 0 1 7-7z'
     'M21 13a2 2 0 0 0-2 2v22a2 2 0 0 0 2 2h22a2 2 0 0 0 2-2V15a2 2 0 0 0-2-2z')
DOT = '<rect x="24.5" y="18.5" width="15" height="15" rx="2.5" fill="{}"/>'


def mark_group(p, dot):
    return f'<path fill="{p}" fill-rule="evenodd" d="{P}"/>' + DOT.format(dot)


def bare(p, dot, size=64, x=0, y=0):
    """The mark on whatever is behind it."""
    s = size / 64
    return f'<g transform="translate({x} {y}) scale({s})">{mark_group(p, dot)}</g>'


def badge(size=64, x=0, y=0):
    """The mark in its black square: app icons and favicons."""
    s = size / 64
    return (f'<g transform="translate({x} {y}) scale({s})">'
            f'<rect width="64" height="64" rx="15" fill="{C["black"]}"/>'
            f'<g transform="translate(10.4 10) scale(0.68)">{mark_group(C["white"], C["magenta"])}</g></g>')


# ----------------------------------------------------------------- wordmark --
WM = json.load(open(os.path.join(HERE, 'wordmark.json')))


def wordmark(cap, x, baseline, print_colour, ok_colour):
    """'PrintOk' with cap height `cap`, baseline at `baseline`."""
    s = cap / WM['capHeight']
    y = baseline - WM['ascent'] * s
    first = ''.join(WM['paths'][:5])
    second = ''.join(WM['paths'][5:])
    return (f'<g transform="translate({x} {y:.2f}) scale({s:.5f})">'
            f'<path fill="{print_colour}" d="{first}"/><path fill="{ok_colour}" d="{second}"/></g>')


def wordmark_width(cap):
    return WM['width'] * cap / WM['capHeight']


def svg(w, h, body, bg=None, label='PrintOk'):
    fill = f'<rect width="{w}" height="{h}" fill="{bg}"/>' if bg else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:g} {h:g}" '
            f'width="{w:g}" height="{h:g}" role="img" aria-label="{label}">{fill}{body}</svg>\n')


def write(rel, text):
    path = os.path.join(HERE, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'w').write(text)
    return path


def png(src, rel, size, height=None):
    out = os.path.join(HERE, rel)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    args = ['rsvg-convert', '-w', str(size)] + (['-h', str(height)] if height else []) + [src, '-o', out]
    subprocess.run(args, check=True)
    return out


def main():
    # Logo
    ink, white, dot = C['black'], C['white'], C['magenta']
    icon = write('app-icons/printok-icon.svg', svg(64, 64, badge()))
    write('logo/printok-mark.svg', svg(64, 64, bare(ink, dot)))
    write('logo/printok-mark-on-dark.svg', svg(64, 64, bare(white, dot)))
    write('logo/printok-mark-ink.svg', svg(64, 64, bare(ink, ink)))
    write('logo/printok-mark-white.svg', svg(64, 64, bare(white, white)))

    cap = 34
    ww = wordmark_width(cap)
    write('logo/printok-wordmark.svg', svg(ww, 48, wordmark(cap, 0, 41, ink, ink)))
    write('logo/printok-wordmark-white.svg', svg(ww, 48, wordmark(cap, 0, 41, white, white)))

    # The wordmark stands on the bowl's lower edge, so the stem drops below the line.
    x, W = 70, 70 + ww + 2
    for name, p, d in (('', ink, dot), ('-on-dark', white, dot), ('-mono-ink', ink, ink), ('-mono-white', white, white)):
        write(f'logo/printok-logo{name}.svg', svg(W, 64, bare(p, d) + wordmark(cap, x, 49, p, p)))

    sw = wordmark_width(28)
    SW = max(sw, 112)
    write('logo/printok-logo-stacked.svg',
          svg(SW, 156, bare(ink, dot, 112, (SW - 112) / 2, 0) + wordmark(28, (SW - sw) / 2, 152, ink, ink)))

    # App icons
    for size in (16, 32, 48, 64, 128, 180, 192, 256, 512):
        png(icon, f'app-icons/printok-{size}.png', size)
    shutil.copy(os.path.join(HERE, 'app-icons/printok-180.png'), os.path.join(HERE, 'app-icons/apple-touch-icon.png'))
    # Maskable: Android crops to a circle, so the mark sits inside the 80% safe zone.
    maskable = write('app-icons/printok-maskable.svg', svg(512, 512, badge(400, 56, 56), bg=C['black']))
    png(maskable, 'app-icons/printok-maskable-512.png', 512)
    subprocess.run([shutil.which('magick') or 'convert'] + [os.path.join(HERE, f'app-icons/printok-{s}.png') for s in (16, 32, 48)]
                   + [os.path.join(HERE, 'app-icons/favicon.ico')], check=True)

    # Social card
    og = write('social/printok-og.svg', svg(1200, 630,
        bare(white, dot, 720, 610, 70)
        + wordmark(74, 80, 190, white, white)
        + ''.join(f'<text x="76" y="{y}" font-family="Space Grotesk, Space Grotesk Light, sans-serif" font-weight="700" '
                  f'font-size="84" letter-spacing="-3" fill="{white}">{t}</text>'
                  for y, t in ((390, 'Scan it.'), (478, 'Pay for it.'), (566, 'Printed.'))), bg=ink))
    png(og, 'social/printok-og.png', 1200, 630)

    # Colours
    write('colors/tokens.css', ':root {\n' + ''.join(
        f'  --printok-{k}: {v}; /* {d} */\n' for k, (v, d) in COLOURS.items()) + '}\n')
    write('colors/tokens.json', json.dumps({k: {'hex': v, 'use': d} for k, (v, d) in COLOURS.items()}, indent=2) + '\n')
    write('fonts/fonts.json', json.dumps([dict(zip(('family', 'role', 'weights', 'url', 'license'), f)) for f in FONTS], indent=2) + '\n')

    # Icons: the site's sprite is the kit's icon set.
    shutil.copy(os.path.join(PUBLIC, 'icons.svg'), os.path.join(HERE, 'icons/icons.svg'))

    # The site uses the kit directly.
    shutil.copy(icon, os.path.join(PUBLIC, 'favicon.svg'))
    for name in ('mark', 'mark-on-dark'):
        shutil.copy(os.path.join(HERE, f'logo/printok-{name}.svg'), os.path.join(PUBLIC, f'images/{name}.svg'))
    shutil.copy(os.path.join(HERE, 'app-icons/apple-touch-icon.png'), os.path.join(PUBLIC, 'apple-touch-icon.png'))
    shutil.copy(os.path.join(HERE, 'app-icons/favicon.ico'), os.path.join(PUBLIC, 'favicon.ico'))
    shutil.copy(os.path.join(HERE, 'social/printok-og.png'), os.path.join(PUBLIC, 'og-image.png'))
    shutil.copy(os.path.join(HERE, 'app-icons/favicon.ico'),
                os.path.join(HERE, '..', 'agent', 'PrintOk.Agent.Tray', 'printok.ico'))
    print('brand kit built')


if __name__ == '__main__':
    os.makedirs(os.path.join(HERE, 'icons'), exist_ok=True)
    main()
