// Match the Worker’s integer microcents while keeping saved remainders in fractions of a cent.
export function accrue(principal:number, ppm:number, remainder=0) {
  const rate=BigInt(Math.floor((Math.pow(1+ppm/1_000_000,1/365)-1)*1e15))
  const micro=BigInt(principal)*rate/1_000_000_000n+BigInt(Math.round(remainder*1_000_000))
  return {paid:Number(micro/1_000_000n),remainder:Number(micro%1_000_000n)/1_000_000}
}
