"""Score a game of ten-pin bowling."""


class BowlingGame:
    """Records rolls one at a time and scores the finished game."""

    FRAMES = 10
    PINS = 10

    def __init__(self):
        self.rolls = []
        self.frame = 1
        self.first_roll = None
        self.fill_balls = 0
        self.last_fill = None

    def roll(self, pins):
        """Record one roll, rejecting anything the rules don't allow."""
        if pins < 0:
            raise ValueError("a roll cannot knock down a negative number of pins")
        if pins > self.PINS:
            raise ValueError("a roll cannot knock down more than ten pins")
        if self.is_complete():
            raise IndexError("cannot roll after the game is over")

        if self.frame > self.FRAMES:
            self._roll_fill_ball(pins)
        elif self.first_roll is None:
            self._roll_first(pins)
        else:
            self._roll_second(pins)
        self.rolls.append(pins)

    def _roll_first(self, pins):
        """Handle the first roll of a normal frame."""
        if pins == self.PINS:
            if self.frame == self.FRAMES:
                self.fill_balls = 2
            self.frame += 1
        else:
            self.first_roll = pins

    def _roll_second(self, pins):
        """Handle the second roll of a normal frame."""
        total = self.first_roll + pins
        if total > self.PINS:
            raise ValueError("a frame cannot total more than ten pins")
        if total == self.PINS and self.frame == self.FRAMES:
            self.fill_balls = 1
        self.first_roll = None
        self.frame += 1

    def _roll_fill_ball(self, pins):
        """Handle the bonus rolls after a strike or spare in the tenth frame."""
        standing = self.PINS
        if self.last_fill is not None and self.last_fill < self.PINS:
            standing = self.PINS - self.last_fill
        if pins > standing:
            raise ValueError("a fill ball cannot hit more pins than are standing")
        self.last_fill = pins
        self.fill_balls -= 1

    def is_complete(self):
        """Tell whether every frame and every fill ball has been rolled."""
        return self.frame > self.FRAMES and self.fill_balls == 0

    def score(self):
        """Add up the whole game, including strike and spare bonuses."""
        if not self.is_complete():
            raise IndexError("cannot score a game that is not finished")

        total = 0
        index = 0
        for _ in range(self.FRAMES):
            if self._is_strike(index):
                total += self.PINS + self._strike_bonus(index)
                index += 1
            elif self._is_spare(index):
                total += self.PINS + self._spare_bonus(index)
                index += 2
            else:
                total += self.rolls[index] + self.rolls[index + 1]
                index += 2
        return total

    def _is_strike(self, index):
        return self.rolls[index] == self.PINS

    def _is_spare(self, index):
        return self.rolls[index] + self.rolls[index + 1] == self.PINS

    def _strike_bonus(self, index):
        return self.rolls[index + 1] + self.rolls[index + 2]

    def _spare_bonus(self, index):
        return self.rolls[index + 2]


def score_game(rolls):
    """Score a complete game given as a list of rolls."""
    game = BowlingGame()
    for pins in rolls:
        game.roll(pins)
    return game.score()


def describe(rolls):
    """Write the game out frame by frame."""
    frames = []
    index = 0
    for _ in range(BowlingGame.FRAMES):
        if rolls[index] == BowlingGame.PINS:
            frames.append("X")
            index += 1
            continue
        first, second = rolls[index], rolls[index + 1]
        mark = "/" if first + second == BowlingGame.PINS else str(second)
        frames.append(f"{first}{mark}")
        index += 2
    frames.extend(str(pins) for pins in rolls[index:])
    return " ".join(frames)


def running_totals(rolls):
    """List the score after each frame."""
    totals = []
    total = 0
    index = 0
    for _ in range(BowlingGame.FRAMES):
        if rolls[index] == BowlingGame.PINS:
            total += sum(rolls[index : index + 3])
            index += 1
        elif rolls[index] + rolls[index + 1] == BowlingGame.PINS:
            total += sum(rolls[index : index + 3])
            index += 2
        else:
            total += sum(rolls[index : index + 2])
            index += 2
        totals.append(total)
    return totals


def self_check():
    """Try a few easy games."""
    games = [
        ("gutter game", [0] * 20, 0),
        ("all ones", [1] * 20, 20),
        ("one spare", [5, 5, 3] + [0] * 17, 16),
        ("perfect game", [10] * 12, 300),
    ]
    for name, rolls, expected in games:
        actual = score_game(rolls)
        if actual != expected:
            raise AssertionError(f"{name}: expected {expected}, got {actual}")
        print(f"{name}: {describe(rolls)} scores {actual}")


if __name__ == "__main__":
    self_check()
