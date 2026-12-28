
PACKAGES = {
    "rr5": {
        "code": "rr5",
        "name": "RR-5",
        "summary": "Monitoring for the five core machines of a rice mill.",
        "machines": ["Sheller", "Whitener 1", "Whitener 2", "Color Sortex", "Compressor"],
        "setupInr": 10000,
        "monthlyInr": 1000,
    },
    "br10": {
        "code": "br10",
        "name": "BR-10",
        "summary": "Monitoring for a full mill line, from pre-cleaning to the dryer and boiler.",
        "machines": [
            "Sheller",
            "Whitener 1",
            "Whitener 2",
            "Color Sortex",
            "Compressor",
            "Pre Cleaner",
            "Dryer Paddy Loading Elevator",
            "Dryer Elevator",
            "Boiler Pump",
        ],
        "setupInr": 10000,
        "monthlyInr": 1000,
    },
}
