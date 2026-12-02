/*!
 * Category icons from Tabler Icons (https://github.com/tabler/tabler-icons).
 * MIT License
 * Copyright (c) 2020-2026 Paweł Kuna
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

const paths={
  all:[
    'M4 4h6v6h-6z',
    'M14 4h6v6h-6z',
    'M4 14h6v6h-6z',
    'M14 14h6v6h-6z',
  ],
  pokemon:[
    'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0',
    'M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
    'M3 12h6m6 0h6',
  ],
  move:[
    'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0',
    'M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
    'M7 12a5 5 0 0 1 5 -5m0 10a5 5 0 0 0 5 -5',
  ],
  ability:[
    'M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2',
    'M16 6a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2',
    'M9 18a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6',
  ],
  item:[
    'M4 12a2 2 0 0 1 2 -2h4a2 2 0 0 1 2 2v7a2 2 0 0 1 -2 2h-4a2 2 0 0 1 -2 -2l0 -7',
    'M6 10v-4a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v4m0 -3h1',
    'M15 7h.01M18 5h.01m0 4h.01M21 3h.01m0 4h.01m0 4h.01',
    'M6.5 15.5h3M8 14v3',
  ],
};

export function dexKindIcon(kind) {
  return `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[kind].map(path=>`<path d="${path}"/>`).join('')}</svg>`;
}
