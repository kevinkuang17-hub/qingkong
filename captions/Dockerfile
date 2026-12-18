FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 tesseract-ocr tesseract-ocr-eng && rm -rf /var/lib/apt/lists/*
RUN --mount=type=secret,id=ca if [ -f /run/secrets/ca ]; then export PIP_CERT=/run/secrets/ca; fi; pip install --no-compile --no-cache-dir faster-whisper==1.1.1 sentencepiece==0.2.1 ctranslate2==4.6.0 'numpy<2.3' 'huggingface-hub<1' tokenizers==0.21.4 av==19.1.0
COPY worker.py /worker.py
ENV HF_HUB_OFFLINE=1 OMP_NUM_THREADS=2
CMD ["python","/worker.py"]
