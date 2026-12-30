// Only the file control lives in the WebView. The system handles camera access.
export const cameraInput = `<!doctype html>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0}input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}</style>
<body>
<input type="file" aria-label="拍照" accept="image/*" capture="environment">
<script>
document.querySelector('input').onchange = async function () {
  const file = this.files[0]
  if (!file) return
  this.value = ''
  const image = new Image()
  image.src = URL.createObjectURL(file)
  try {
    await image.decode()
    const scale = Math.min(1, 480 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    window.nsh.postMessage(canvas.toDataURL('image/jpeg', 0.86).split(',')[1])
  } catch {
    window.nsh.postMessage('error')
  } finally {
    URL.revokeObjectURL(image.src)
  }
}
</script>`
