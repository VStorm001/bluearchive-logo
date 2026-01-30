from fontTools.ttLib import TTFont
import json
import os
from fontTools.pens.boundsPen import BoundsPen

def generate_blacklist():
    font_path = 'public/fonts/RoGSans/RoGSanSrfStd-Bd.otf'
    output_path = 'src/utils/blacklist.json'
    
    print(f"Loading font from {font_path}...")
    font = TTFont(font_path)
    cmap = font.getBestCmap()
    glyph_set = font.getGlyphSet()
    
    blacklist = []
    
    print("Scanning glyphs...")
    # Check common ranges or all? Cmap keys are integers.
    # We care about characters that map to the "fake" glyphs.
    
    # Based on previous analysis:
    # U+2F4D -> cid05349 (Bounds: 919x922?? No wait, previous analysis said W:919 H:922 for U+2F4D??)
    # Let's re-read the previous analysis output carefully.
    
    # Previous output:
    # Char       Glyph      Bounds (xMin, yMin, xMax, yMax)
    # U+2F4D     cid05349   (408, 452, 592, 636)           W:184 H:184
    # U+6F22     cid01533   (40, -82, 959, 840)            W:919 H:922
    
    # So the "fake" glyphs have W:184, H:184.
    # The period '.' (U+002E) had:
    # U+002E     cid00015   (150, -13, 343, 180)           W:193 H:193
    
    # So the threshold <= 184 seems correct and safe (184 < 193).
    
    count = 0
    for code, glyph_name in cmap.items():
        if code < 0x20: continue # Skip control chars
        
        glyph = glyph_set[glyph_name]
        pen = BoundsPen(glyph_set)
        glyph.draw(pen)
        bounds = pen.bounds
        
        if bounds:
            w = bounds[2] - bounds[0]
            h = bounds[3] - bounds[1]
            
            # The fake glyphs seem to be exactly 184x184
            if w <= 184 and h <= 184:
                # Double check: ensure it's not a space or very thin space
                # Space usually has no outlines (None bounds), but some might.
                # But space usually has 0 width bounds?
                # Let's include it in blacklist, worst case we use fallback font for super small things.
                # Actually, we should check if fallback font supports it better?
                # For now, let's just collect them.
                blacklist.append(chr(code))
                count += 1
    
    print(f"Found {count} characters with small bounding boxes.")
    
    # Ensure directory exists
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(blacklist, f, ensure_ascii=False)
        
    print(f"Blacklist saved to {output_path}")

    # Validation
    test_chars = ['⽍', '⽎', '⽏', '.', 'A']
    print("\nValidation:")
    with open(output_path, 'r', encoding='utf-8') as f:
        loaded_list = json.load(f)
        for c in test_chars:
            print(f"'{c}' in blacklist: {c in loaded_list}")

if __name__ == "__main__":
    generate_blacklist()
