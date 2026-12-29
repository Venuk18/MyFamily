def rock_paper_scissors_points(move: int, opponents: list[int], base_points: int) -> int:
    """Round-robin score, averaged across opponents. Ties earn half credit."""
    if move not in (0, 1, 2) or not opponents:
        return 0
    valid = [other for other in opponents if other in (0, 1, 2)]
    if not valid:
        return 0
    units = sum(1 if move == other else 2 if (move - other) % 3 == 1 else 0 for other in valid)
    return round(base_points * units / (2 * len(valid)))
