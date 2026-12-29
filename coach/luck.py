"""A small random generator that web/src/engine/luck.ts copies exactly (mulberry32)."""


class Luck:
    def __init__(self, seed):
        self.state = seed & 0xFFFFFFFF

    def random(self):
        self.state = (self.state + 0x6D2B79F5) & 0xFFFFFFFF
        t = self.state
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return (t ^ (t >> 14)) / 4294967296

    def seed(self):
        return int(self.random() * 2 ** 32)

    def choice(self, options):
        options = list(options)
        return options[int(self.random() * len(options))]

    def sample(self, options, count):
        pool = list(options)
        return [pool.pop(int(self.random() * len(pool))) for _ in range(count)]
