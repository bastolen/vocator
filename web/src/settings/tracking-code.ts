/** The code for a website. What a page asks before the script is there waits in `vo.q`. */
export const codeFor = (script: string) =>
  `<script>window.vo = window.vo || function () { (vo.q = vo.q || []).push(arguments) }</script>
<script async src="${script}"></script>`;
