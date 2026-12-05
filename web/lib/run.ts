// One real task on Robinhood Chain mainnet (id 4663), paid by the escrow on 5 Dec 2026.
// Wallets and transaction hashes are left out on purpose; the page tells the story without them.

export const RUN = {
  task: "fa7424171f497415",
  date: "5 Dec 2026",
  summary: "Exploit check: a small contract that holds ETH deposits",
  bounty: "10",
  attempts: 3,
  deadlineHours: 72,
  arbiterKey: "60272c8782d0bebcc41789a949c53498d3f704c01e6c683e486f2f1658f7e202",
  commitment: "0xc857e09eab4b77ffc06c414627cd35ec545cef943a308ae8763af121a3a858b5",
  termsBox: {v: 1, to: "60272c8782d0bebcc41789a949c53498d3f704c01e6c683e486f2f1658f7e202", epk: "156ad5f0b1e926167cff3ff6686cf45b0b70e8c2ed80c17fb33e866ed9796044", iv: "5ee81e24ee7edb8a5d85b453", ct: "2NWdBkbdEICB8akarSH899/honYb4cMzz7u69kxTmDsQxoHv88y6t8dkxCpT/rtdfANmXI+L2qbxoDNCUpkOc0y0Mi33ZGliHfXG4CKPiieTvbPC5zKjsDeMyFgDgqPfD373lPRtV8DKny6eaa30mPv6POSQeNqf+L4bjtdQBtX7s7FIdedyUs7TSfOY8YzOOPMaBHXntdkLWrqhy4ATD3uMjrtUtAsoaNkXb3vOItQljHuR8PqPtVzv40z3WKQZM5AQtK7UP0LedOo+ZoE4n42PZLwr9PJCnBXEZPNnf2jLenaniD5+p9Seuy/Si8yiwr+BMeL81eIO+EBLd5enzTLQCr4u5EP/vfr6o4ZH9DXD8XPMbtQcp2m+vT1rk4UzJy6yoiAY4uSqdHQCipqCNco2s7Qz2WYYxGnw+OWr+NvROQ97g3+Ehdzbb8MfZhk7qjRYP/C0e0uF401ps1abUc5//DO3v2B2AsXheaaC9ruXpUqDPaEltlwqlbf2ZbF1oRwnn7EyRIZGEbj+IGv5o8RGiDhUE6L8hpv71pT6MzfJWusmXaUvz3mzB5a7h32+0/ayXmIqPm+DP1crnILy6a01odXWdKeMt7yzI0ehIhZQ0v0+E3MPBSLZ/bWMQqL0j6cDy6DJTEsCA+v2hc0U4JWViSiOxOcEcFeEuaCfi785/pmxl3ZlIphXvrRQKCl29jPM/kweUL46Xlkm5Z7gP0or8I3JNQ6IO+F3ayIc3JpbFs1zYTWPuIMwScmal1niITiMfuPwCiSHLNRh+yvr4rqBSQ0i/ywYtzD5bDsCr6oWyhfE5tpibHkykdDbrAhszE8JRIPeTvTaXf5pSn5OO19BcGi1PYSgEcI2Bb/FsFDGw7rx6K3io6yHEiN06dpf6HduvqJ89pM5ehAmghU1tP4nIZ3DpnbRW50tqqhOA7rfQW1vHE6SpoR9cmvMuUc0QOqTdFQtPapVhSSxfBkoM1L5XKgns3aaX7lT0yzEV1fhjSEJYQyStC5In3l6UmOQM/WymnX25tu06gXezjCdhafgqF5npNCyPy8wTeUtPQO+mB/V3gZstcRdPmOmV3oZSRcrqeVaj4MqjCujZbQ/+JE50PHkWF9M26QKLW+8u0WUNm4/xh5uZ/yW47FuCfMzuHSsornbvQ=="}
};

export const short = (h: string, a = 6, b = 4) => (h.length > a + b + 2 ? `${h.slice(0, a)}…${h.slice(-b)}` : h);
