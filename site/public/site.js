const shot = document.querySelector('#shot')
const steps = document.querySelectorAll('[data-shot]')
for (const step of steps) {
  step.addEventListener('click', () => {
    for (const item of steps) item.setAttribute('aria-pressed', String(item === step))
    shot.src = 'img/' + step.dataset.shot + '.png'
    shot.alt = step.querySelector('span').firstChild.textContent + '演示界面'
  })
}
