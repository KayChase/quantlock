"""Local-only performance, resilience and post-quantum crypto benchmarking lab.

Every request this package generates goes to the project's own test server
(bench/target.py) on an internal Docker network. See bench/guard.py.
"""

__version__ = "0.1.0"
