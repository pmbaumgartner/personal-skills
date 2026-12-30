# Replacing examples with a property

Ask what the surviving examples have in common. Can you state one rule for all supported inputs in the group and check it without copying the implementation?

## Choose the smallest useful check

- **Delete** cases that catch no distinct bug. If an existing property already checks the rule, see whether it reliably exercises the important inputs.
- **Keep examples or a table** when the rows explain different decisions, spellings, or errors. A short list of supported command aliases is clearer and exhaustive. Sampling the same list loses that guarantee.
- **Use a property** when combinations of values, lengths, order, or duplicates make examples cumbersome. Generate inputs that exercise the rule and shrink to understandable failures. Prefer extending an existing property. Count the generator, setup, and runtime when judging whether the change pays off.

For each distinct bug the examples catch, name the assertion and input that will still expose it. Keep regressions, boundaries, and promised examples as fixed cases when they matter on every run. A generator that *can* produce a particular input gives no such guarantee.

## Example — replace a table of expected batches

Suppose a suite spells out the expected batches for many lists and capacities. The function returns a list of lists. The contract promises full batches except possibly the last, no empty batches, and every item in order, including duplicates. In a project using Python and Hypothesis, one test can express all three requirements.

```python
from hypothesis import example, given, strategies as st

@example(items=[], size=2)
@example(items=[3, 1, 3, 2], size=2)
@example(items=[3, 1, 3, 2, 4], size=2)
@given(
    items=st.lists(st.integers(-10, 10), max_size=64),
    size=st.integers(1, 16),
)
def test_batches_preserve_items_and_fill_in_order(items, size):
    groups = batches(items.copy(), size)
    assert [x for group in groups for x in group] == items
    assert all(len(group) == size for group in groups[:-1])
    if groups:
        assert 1 <= len(groups[-1]) <= size
```

Flattening alone would accept a batch per item. Checking lengths alone would accept swapped items. The fixed cases catch an empty batch after an exact fit and a dropped final item. All three pass if the function always batches in pairs. Generating capacities exposes that bug with just `items=[0, 0]` and `size=1`.

Keep a separate test for rejection of zero capacity if promised. If a particular capacity triggers a known regression, pin that input too.

## When a property would be weaker

A title parser test that compares its key to `normalize(expected_base)` can pass when both sides use a broken normalizer that returns `""`. Generating more titles won't help. Even `normalize(normalize(x)) == normalize(x)` passes for that bug.

For a supported numeric suffix, generate an already normalized base and a part number, append the suffix, and compare the parsed pair directly to the original inputs. Keep distinct syntax and punctuation cases with literal expected keys.

## Recommend and verify

Give the replacement and its cuts **one number**. Name the cases, the generated inputs, the rule, a bug it catches, and what stays fixed. Flag any new dependency or material runtime cost before approval.

> 3. `tests/test_batches.py:18–64` `test_full_batches` and `test_partial_batches` (Property replacement)
>
>    Replace both tables with one property over lists and capacities. Check order, contents, and batch lengths so dropping the tail fails. Keep empty input, exact fit, and a partial last batch as fixed examples. Leave `test_zero_capacity` alone.

After acceptance, run the proposed check on the old examples before removing them. Verify it rejects a plausible broken result the old tests caught. If a case checks something extra, keep that assertion. Use fresh state per generated input and run the affected tests with the project's usual settings.
