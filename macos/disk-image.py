from pathlib import Path
app = Path(defines['app']).resolve()
files = [str(app)]
symlinks = {'Applications': '/Applications'}
format = 'ULFO'
filesystem = 'HFS+'
badge_icon = str(app / 'Contents/Resources/FogCity.icns')
icon_locations = {app.name: (130, 126), 'Applications': (420, 126)}
window_rect = ((240, 185), (550, 280))
default_view = 'icon-view'
icon_size = 108
text_size = 14
background = 'builtin-arrow'
show_toolbar = False
show_sidebar = False
show_status_bar = False
show_pathbar = False
