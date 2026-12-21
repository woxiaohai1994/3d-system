export function lightingFromSun(height: number) {
  return height < -0.14 ? 'night' : height < 0.1 ? 'sunset' : 'studio'
}
