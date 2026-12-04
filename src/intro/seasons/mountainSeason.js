const PALETTES={
  spring:{foot:'#7fa36b',rock:'#8f9f93',haze:'#c2d8cc',snow:'#f3f3e7',line:.94},
  summer:{foot:'#416f51',rock:'#738981',haze:'#aacdd6',snow:'#f3f6ef',line:1.16},
  autumn:{foot:'#ad824c',rock:'#967257',haze:'#ddbd91',snow:'#f6ecdd',line:1.16},
  winter:{foot:'#8babb8',rock:'#7895ab',haze:'#d3e0ed',snow:'#eff6ff',line:.28},
};
export function mountainSeason(season){return PALETTES[season] || PALETTES.spring;}
