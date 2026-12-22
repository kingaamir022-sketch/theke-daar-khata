import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// v1.8.1 bug: pullRef hook PIN/login early-return ke BAAD tha, is liye
// PIN unlock par React "Rendered more hooks" crash = white screen.
// Yeh test usi ghalti ko dobara aane se rokta hai.
describe('PIN ke baad white screen (hooks order)', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');

  it('App ke saare hooks pehle early return se pehle hain', () => {
    const firstReturn = app.indexOf('if (!state) return');
    expect(firstReturn).toBeGreaterThan(0);
    const before = app.slice(0, firstReturn);
    const after = app.slice(firstReturn, app.indexOf('type Ctx ='));
    expect(before).toContain('const pullRef = useRef');
    // Early returns ke baad App component mein koi hook nahi hona chahiye
    expect(after).not.toMatch(/use(State|Effect|Ref|Memo)\s*\(/);
  });

  it('ErrorBoundary hai taake white screen kabhi na aaye', () => {
    expect(main).toContain('class ErrorBoundary');
    expect(main).toContain('getDerivedStateFromError');
    expect(main).toContain('window.location.reload()');
  });
});
