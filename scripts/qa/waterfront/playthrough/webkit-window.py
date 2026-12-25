#!/usr/bin/python3.12 -I
"""The window of the robots' WebKitGTK runs (webdriver.mjs): what `MiniBrowser --automation` is, with room for the whole game.

WebKit ends a page of its own at 8 GB on a computer with 16 GB or less. On a Mac the graphics driver keeps the game's pictures
outside the page; with software graphics they lie in it, 2 GB and more, so the page of a race passes 8 GB here that would stay
under it there. This window lets it grow to 14 GB, and says so when WebKit ends the page all the same.

It also keeps what a page saves, as a player's browser does. MiniBrowser's automation window is a private one, and there the
album's photos are gone after a reload (WebKit gives such a page no IndexedDB). Each run has an empty folder of its own, so
each run is a first visit.

`--pid-file=FILE` writes the number of this process there. SIGUSR1 then hides the window and SIGUSR2 shows it again: the page
is hidden as one behind another window or tab (webdriver.mjs background).
Needs gir1.2-webkit2-4.1, gir1.2-gtk-3.0 and python3-gi.
"""
import os
import shutil
import signal
import sys
import tempfile

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2  # noqa: E402

# (3 GB is WebKit's own base for "clear your caches": its shares of 0.33 and 0.5 stay as they are. A threshold of 0 would
# not mean "never", but WebKit's own 8 GB)
BASE_MB, KILL_MB = 3072, 14 * 1024
memory = WebKit2.MemoryPressureSettings.new()
memory.set_memory_limit(BASE_MB)
memory.set_kill_threshold(KILL_MB / BASE_MB)

folder = tempfile.mkdtemp(prefix="fogcity-webkit-")
data = WebKit2.WebsiteDataManager(base_data_directory=folder + "/data", base_cache_directory=folder + "/cache")
context = WebKit2.WebContext(website_data_manager=data, memory_pressure_settings=memory)
context.set_automation_allowed(True)


windows = []


def show(on):
    for window in windows:
        window.show_all() if on else window.hide()
    return GLib.SOURCE_CONTINUE


def create_web_view(_session):
    settings = WebKit2.Settings()
    settings.set_enable_webgl(True)
    settings.set_enable_webaudio(True)
    view = WebKit2.WebView(
        web_context=context,
        is_controlled_by_automation=True,
        settings=settings,
        automation_presentation_type=WebKit2.AutomationBrowsingContextPresentation.WINDOW,
    )
    window = Gtk.Window()
    window.set_default_size(1024, 768)
    window.add(view)
    window.show_all()
    windows.append(window)
    view.connect("close", lambda _view: window.destroy())
    view.connect("web-process-terminated", lambda _view, why: print("The page ended:", why.value_nick, file=sys.stderr, flush=True))
    window.connect("destroy", lambda _window: Gtk.main_quit())
    return view


def automation_started(_context, session):
    info = WebKit2.ApplicationInfo.new()
    info.set_name("MiniBrowser")
    info.set_version(WebKit2.get_major_version(), WebKit2.get_minor_version(), WebKit2.get_micro_version())
    session.set_application_info(info)
    session.connect("create-web-view", create_web_view)


context.connect("automation-started", automation_started)
Gtk.init(None)
for name in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
    GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, name, Gtk.main_quit)
GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, signal.SIGUSR1, show, False)
GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, signal.SIGUSR2, show, True)
for argument in sys.argv[1:]:
    if argument.startswith("--pid-file="):
        with open(argument.split("=", 1)[1], "w", encoding="ascii") as file:
            file.write(str(os.getpid()))
try:
    Gtk.main()
finally:
    shutil.rmtree(folder, ignore_errors=True)
