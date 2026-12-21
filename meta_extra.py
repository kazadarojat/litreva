"""Additional random-effects diagnostics: Paule-Mandel tau², Hartung-Knapp interval,
prediction interval and Egger's regression test. Standard library only."""
import math


def _beta_fraction(a, b, x):
    """Continued fraction for the incomplete beta function (Lentz's method)."""
    tiny = 1e-300
    c, d = 1.0, 1 - (a + b) * x / (a + 1)
    d = 1 / (d if abs(d) > tiny else tiny)
    result = d
    for m in range(1, 300):
        for numerator in (m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)),
                          -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))):
            d = 1 + numerator * d
            d = 1 / (d if abs(d) > tiny else tiny)
            c = 1 + numerator / c
            c = c if abs(c) > tiny else tiny
            result *= d * c
        if abs(d * c - 1) < 1e-14:
            break
    return result


def t_p_value(t, df):
    """Two-sided p-value of Student's t."""
    x = df / (df + t * t)
    if x <= 0:
        return 0.0
    if x >= 1:
        return 1.0
    a, b = df / 2, .5
    front = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log1p(-x))
    if x < (a + 1) / (a + b + 2):
        return front * _beta_fraction(a, b, x) / a
    return 1 - front * _beta_fraction(b, a, 1 - x) / b


def t_critical(df, level=.95):
    low, high = 0.0, 1000.0
    for _ in range(200):
        middle = (low + high) / 2
        if t_p_value(middle, df) > 1 - level:
            low = middle
        else:
            high = middle
    return (low + high) / 2


def _weighted(rows, tau):
    weights = [1 / (r["se"] ** 2 + tau) for r in rows]
    total = sum(weights)
    effect = sum(w * r["effect"] for w, r in zip(weights, rows)) / total
    spread = sum(w * (r["effect"] - effect) ** 2 for w, r in zip(weights, rows))
    return effect, total, spread


def paule_mandel(rows):
    df = len(rows) - 1
    if _weighted(rows, 0)[2] <= df:
        return 0.0
    low, high = 0.0, 1.0
    while _weighted(rows, high)[2] > df and high < 1e30:
        high *= 4
    for _ in range(200):
        middle = (low + high) / 2
        if _weighted(rows, middle)[2] > df:
            low = middle
        else:
            high = middle
    return (low + high) / 2


def egger(rows):
    """Regression of effect/se on 1/se; the intercept tests funnel plot asymmetry."""
    k = len(rows)
    if k < 3:
        return None
    x = [1 / r["se"] for r in rows]
    y = [r["effect"] / r["se"] for r in rows]
    mean_x, mean_y = sum(x) / k, sum(y) / k
    sxx = sum((v - mean_x) ** 2 for v in x)
    if sxx <= 1e-12 * max(1, mean_x ** 2) * k:
        return None
    slope = sum((a - mean_x) * (b - mean_y) for a, b in zip(x, y)) / sxx
    intercept = mean_y - slope * mean_x
    residual = sum((b - intercept - slope * a) ** 2 for a, b in zip(x, y)) / (k - 2)
    se = math.sqrt(residual * (1 / k + mean_x ** 2 / sxx))
    if se <= 0:
        return None
    t = intercept / se
    return {"intercept": intercept, "se": se, "t": t, "df": k - 2, "p": t_p_value(t, k - 2), "k": k}


def diagnostics(rows, tau2_dl):
    """Extra results for a random-effects summary; entries are None when not estimable."""
    k = len(rows)
    result = {"hartung_knapp": None, "prediction": None, "paule_mandel": None, "egger": egger(rows)}
    if k < 2:
        return result
    effect, total, spread = _weighted(rows, tau2_dl)
    critical = t_critical(k - 1)
    # Never narrower than the conventional interval (ad hoc correction).
    se = math.sqrt(max(1.0, spread / (k - 1)) / total)
    result["hartung_knapp"] = {"effect": effect, "lo": effect - critical * se, "hi": effect + critical * se, "df": k - 1}
    if k >= 3:
        half = t_critical(k - 2) * math.sqrt(tau2_dl + 1 / total)
        result["prediction"] = {"lo": effect - half, "hi": effect + half, "df": k - 2}
    tau = paule_mandel(rows)
    center, weight, _ = _weighted(rows, tau)
    half = 1.95996398454 * math.sqrt(1 / weight)
    result["paule_mandel"] = {"tau2": tau, "effect": center, "lo": center - half, "hi": center + half}
    return result
