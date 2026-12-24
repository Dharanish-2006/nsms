import re


def device_label(user_agent):
    """A short, readable name for a sign-in, such as "Chrome on Android" or "Android app"."""
    ua = user_agent or ""
    if "Android" in ua and re.search(r"; wv\)|Version/\d+\.\d+ Chrome", ua):
        return "RicemillMart Android app"
    if "iPhone" in ua or "iPad" in ua:
        system = "iPhone" if "iPhone" in ua else "iPad"
    elif "Android" in ua:
        system = "Android"
    elif "Windows" in ua:
        system = "Windows"
    elif "Mac OS X" in ua or "Macintosh" in ua:
        system = "Mac"
    elif "CrOS" in ua:
        system = "Chromebook"
    elif "Linux" in ua:
        system = "Linux"
    else:
        system = ""
    if "Edg/" in ua or "EdgA/" in ua:
        browser = "Edge"
    elif "OPR/" in ua or "Opera" in ua:
        browser = "Opera"
    elif "Firefox/" in ua or "FxiOS/" in ua:
        browser = "Firefox"
    elif "SamsungBrowser" in ua:
        browser = "Samsung Internet"
    elif "Chrome/" in ua or "CriOS/" in ua:
        browser = "Chrome"
    elif "Safari/" in ua:
        browser = "Safari"
    else:
        browser = ""
    if browser and system:
        return f"{browser} on {system}"
    return browser or system or "Unknown device"
